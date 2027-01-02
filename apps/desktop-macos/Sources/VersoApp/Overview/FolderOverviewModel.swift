import Foundation
import Observation
import VersoMetadata
import VersoSystem

/// What the open folder holds, and what it asks from the person.
///
/// The shared core counts, orders and proposes. This class asks it again after each change, and runs
/// what the person decided.
@MainActor
@Observable
final class FolderOverviewModel {
    /// A window over the overview, to check something before it is written.
    enum Sheet: Identifiable {
        case event(PhotoEvent)
        /// By the path of their folder: the answer to a question changes what is shown.
        case printedDates(String)
        case duplicates([DuplicateGroup])
        case births
        case map

        var id: String {
            switch self {
            case let .event(event): "event:\(event.groupID)"
            case let .printedDates(folder): "dates:\(folder)"
            case let .duplicates(groups): "duplicates:\(groups.map(\.groupID))"
            case .births: "births"
            case .map: "map"
            }
        }
    }

    private struct Scope: Encodable, Equatable, Sendable {
        let ruleID: String
        let relativeSubfolderPath: String?
    }

    private static let pause = Duration.milliseconds(250)

    private(set) var summary: FolderSummary?
    private(set) var todo: FolderTodo?
    private(set) var openID: FolderTodo.Kind?
    private(set) var showsAll = false
    var sheet: Sheet?
    /// An answer of the person is being written.
    private(set) var isWorking = false
    private(set) var isFindingFaces = false
    /// The photos have no second copy on another disk.
    private(set) var needsBackup = false
    /// The copies that are ready, while faded photos are restored.
    private(set) var restored: (done: Int, all: Int)?

    let browser: PhotoBrowser
    let editor: PhotoEditor
    let faces: FaceReview
    let places: PlaceSearch
    let dates: DateReader

    @ObservationIgnored private let daemon: DaemonController
    @ObservationIgnored private let text: () -> AppText
    @ObservationIgnored private var observations: [@MainActor () -> Void] = []
    @ObservationIgnored private var scope: Scope?
    /// The order of the rows when the person started to work. It does not move anymore.
    @ObservationIgnored private var kept: [FolderTodo.Kind] = []
    /// The questions about a photo that the person already saw.
    private var passed: Set<String> = []
    private var shownKey: KeyPhoto?
    /// The photo that was just dated or located, while its event is on the screen.
    @ObservationIgnored private var checked: KeyPhoto?
    @ObservationIgnored private var isShown = false
    @ObservationIgnored private var hasFailed = false
    @ObservationIgnored private var isOutdated = false
    @ObservationIgnored private var asking: Task<Void, Never>?
    @ObservationIgnored private var lastQuestion = 0
    @ObservationIgnored private var lastAnswer = 0
    @ObservationIgnored private var working: Task<Void, Never>?

    init(daemon: DaemonController, browser: PhotoBrowser, inspector: PhotoInspector, text: @escaping () -> AppText) {
        self.daemon = daemon
        self.browser = browser
        self.text = text
        editor = inspector.editor
        faces = inspector.faces
        places = PlaceSearch(folders: daemon.folders)
        dates = DateReader(folders: daemon.folders)

        let photos = browser.changes.add { [weak self] in
            if $0 == .photos || $0 == .details { self?.ask() }
        }
        let library = daemon.libraryChanges.add { [weak self] _ in self?.ask() }
        let named = faces.answers.add { [weak self] in self?.ask() }
        let analyses = daemon.photoIndex.discoveries.add { [weak self] in self?.ask() }
        let dismissals = daemon.photoIndex.dismissals.add { [weak self] in self?.ask() }
        observations = [photos.cancel, library.cancel, named.cancel, analyses.cancel, dismissals.cancel]
    }

    func close() {
        observations.forEach { $0() }
        observations = []
        asking?.cancel()
        sheet = nil
    }

    /// Nothing is asked while another screen is in its place.
    func show(_ isShown: Bool) {
        self.isShown = isShown
        guard isShown, let source = browser.source else { return }
        let next = Scope(ruleID: source.ruleID, relativeSubfolderPath: source.relativePath)
        if next != scope {
            scope = next
            asking?.cancel()
            asking = nil
            (summary, todo, openID, sheet, checked) = (nil, nil, nil, nil, nil)
            (kept, passed, showsAll, hasFailed) = ([], [], false, false)
            ask()
        } else if isOutdated {
            ask()
        }
    }

    // MARK: - Questions to the core

    /// Asks once at a time. What changes in the meantime is asked right after.
    private func ask() {
        isOutdated = true
        guard isShown, asking == nil else { return }
        asking = Task {
            while isOutdated, isShown, !Task.isCancelled {
                try? await Task.sleep(for: Self.pause)
                guard !Task.isCancelled else { return }
                isOutdated = false
                await read()
            }
            if !Task.isCancelled { asking = nil }
        }
    }

    /// Waits until the list knows the last answer.
    private func refresh() async {
        isOutdated = false
        await read()
    }

    private func readBackup() async {
        guard let answer = try? await daemon.folders.forward("getBackupStatus", payload: "{}"),
              let backup = try? JSONDecoder().decode(BackupStatus.self, from: Data(answer.text.utf8)) else { return }
        needsBackup = backup.isMissing
    }

    private func read() async {
        await readBackup()
        guard let scope else { return }
        lastQuestion += 1
        let question = lastQuestion
        async let counted: FolderSummary? = try? daemon.folders.ask("summarizeFolder", scope)
        async let found = findTodo(in: scope)
        let (summary, todo) = await (counted, found)
        // An answer that was slower than the next one is already old.
        guard scope == self.scope, question > lastAnswer else { return }
        lastAnswer = question
        if let summary { self.summary = summary }
        if let todo {
            self.todo = todo
            shownKey = keyPhoto
            faces.show(todo.faces)
        }
    }

    private func findTodo(in scope: Scope) async -> FolderTodo? {
        // While the photos are read, what they miss is not known yet.
        guard !browser.isLoading, !browser.isReadingDetails, browser.hasLocalPhotos else { return nil }
        let request = FolderTodoRequest(
            ruleID: scope.ruleID, subfolder: scope.relativeSubfolderPath, kept: kept.map(\.rawValue)
        )
        do {
            let answer = try await daemon.exports.findFolderTodo(request)
            return try JSONDecoder().decode(FolderTodo.self, from: Data(answer.text.utf8))
        } catch {
            // Said once: the list is asked again after each change.
            if scope == self.scope, todo == nil, !hasFailed {
                hasFailed = true
                editor.fail(error)
            }
            return nil
        }
    }

    var isReading: Bool {
        browser.isLoading || browser.isReadingDetails || (browser.hasLocalPhotos && todo == nil)
    }

    // MARK: - List

    /// The event of a photo that was just dated was already seen: it is not asked about twice.
    var keyPhotos: [KeyPhoto] { (todo?.keyPhotos ?? []).filter { !passed.contains($0.id) } }

    /// The one on the screen stays there when the list changes: the person can be typing its date. The
    /// analysis can also find another photo of its event, which then has another name.
    var keyPhoto: KeyPhoto? {
        guard let shownKey else { return keyPhotos.first }
        if let same = keyPhotos.first(where: { $0.id == shownKey.id }) { return same }
        guard let same = keyPhotos.first(where: shownKey.asksTheSame(as:)) else { return keyPhotos.first }
        return same.shown(as: shownKey)
    }

    var allRows: [FolderTodo.Row] {
        (todo?.rows ?? []).filter { $0.kind != .keyPhotos || !keyPhotos.isEmpty }
    }
    var rows: [FolderTodo.Row] { showsAll ? allRows : allRows.filter(\.isFirst) }

    func showAll() { showsAll = true }

    /// Opens a row, or closes it.
    func toggle(_ kind: FolderTodo.Kind) {
        kept = allRows.map(\.kind)
        openID = openID == kind ? nil : kind
    }

    func modified(_ path: String) -> Int64 { browser.photo(path)?.modifiedAtUnixMs ?? 0 }

    /// Runs one answer of the person at a time. A failure is shown, and the choices stay on the screen.
    private func run(_ work: @escaping () async throws -> Void) {
        guard !isWorking else { return }
        isWorking = true
        working = Task {
            do { try await work() } catch { editor.fail(error) }
            isWorking = false
        }
    }

    /// What a person typed is never dropped: it waits for the work before.
    private func runNext(_ work: @escaping () async throws -> Void) {
        guard isWorking, let working else { return run(work) }
        Task {
            await working.value
            runNext(work)
        }
    }

    var isBusy: Bool { isWorking || editor.isBusy }

    /// Hides suggestions, also the next time the app opens.
    func dismiss(_ keys: [String]) { run { [self] in try await hide(keys) } }

    private func hide(_ keys: [String]) async throws {
        try await daemon.refuse(keys)
        await refresh()
    }

    /// The photos that still have the name of a camera get the one of their folder. One undo brings it back.
    func replaceCameraNames() {
        struct Request: Encodable, Sendable {
            let ruleID: String
            let relativeSubfolderPath: String?
            let onlyCameraNames = true
        }
        guard let scope else { return }
        let request = Request(ruleID: scope.ruleID, relativeSubfolderPath: scope.relativeSubfolderPath)
        run { [self] in
            let before = WatchedLibrary.read(try await daemon.folders.snapshot())
            let after = WatchedLibrary.read(try await daemon.change("executeNumberExisting", request))
            let count = after?.renamedCount(since: before) ?? 0
            if count > 0 { editor.say(text().renamedFiles(count), canUndo: true) }
            await refresh()
        }
    }

    // MARK: - People

    /// Looks at the photos that the analysis did not reach yet.
    func findFaces() {
        guard let scope, !isFindingFaces else { return }
        isFindingFaces = true
        Task {
            do {
                _ = try await daemon.photoIndex.analyzePeople(
                    ruleID: scope.ruleID, subfolder: scope.relativeSubfolderPath, analyzeFirst: true
                )
            } catch {
                editor.fail(error)
            }
            isFindingFaces = false
            faces.read()
            ask()
        }
    }

    /// macOS asks the person if Verso can read the contacts, or tells where to change the answer.
    func askContacts() {
        run { [self] in
            try await PrivacyAccess.contacts.require()
            await daemon.contactYears.update()
            await refresh()
        }
    }

    func importContacts() {
        run { [self] in
            let answer = try await daemon.exports.importContacts()
            daemon.contactYears.tell(try JSONDecoder().decode(ContactList.self, from: Data(answer.text.utf8)))
            await refresh()
        }
    }

    /// The person already keeps a copy somewhere else: Verso does not ask again, in any folder.
    func hasOtherCopy() {
        needsBackup = false
        dismiss(["backup"])
    }

    /// What Verso already knows of this person.
    func life(of name: String) async -> PersonLife? {
        try? await daemon.folders.ask("getKnownPerson", ["name": name])
    }

    func contactSearch() -> NameSearch { NameSearch(exports: daemon.exports) { [] } }

    /// "Maman" is this contact: the year comes from there, now and when it is corrected.
    func link(_ name: String, to contact: String) {
        run { [self] in
            try await daemon.change("linkContact", ["name": name, "contact": contact])
            await refresh()
        }
    }

    /// The contact with this name is someone else.
    func refuseBirths(of names: [String]) { dismiss(names.map { "birth:\($0.lowercased())" }) }
    /// The person does not know. A contact can still tell it later.
    func forgetBirth(of name: String) { dismiss(["birth_unknown:\(name.lowercased())"]) }

    func saveYear(_ command: String, of name: String, _ year: Int?) {
        struct LifeYear: Encodable, Sendable {
            let name: String
            let year: Int?
        }
        runNext { [self] in
            try await daemon.change(command, LifeYear(name: name, year: year))
            await refresh()
        }
    }

    func confirmBirths(_ years: [String: Int]) {
        struct Births: Encodable, Sendable {
            struct Person: Encodable, Sendable {
                let name: String
                let year: Int
            }
            let people: [Person]
        }
        run { [self] in
            let people = years.map { Births.Person(name: $0.key, year: $0.value) }
            try await daemon.change("setBirthYears", Births(people: people))
            sheet = nil
            editor.say(text().birthsConfirmed(people.count))
            await refresh()
        }
    }

    // MARK: - Photos to date or to locate first

    /// Writes the answer in this photo, then opens its event for the others.
    func answer(_ key: KeyPhoto, for path: String, with fields: DraftFields) {
        guard let patch = fields.patch else { return }
        let scope = scope
        run { [self] in
            let outcome = await editor.save(patch, in: [path]) { text, _ in text.keyPhotoSaved }
            // The event of a folder does not open over another one.
            guard outcome.updatedCount > 0, scope == self.scope else { return }
            // The list must know the answer before the event opens: its question is then another one.
            await refresh()
            guard scope == self.scope else { return }
            checked = KeyPhoto(
                filePath: key.filePath, event: key.event,
                missesDate: key.missesDate && patch.dateText == nil,
                missesPlace: key.missesPlace && fields.place == nil
            )
            sheet = .event(key.event)
        }
    }

    /// Nobody can say when or where: this event is never asked about again.
    func giveUp(on key: KeyPhoto) { dismiss(["key_photo:\(key.filePath)"]) }

    /// The window of an event closed, with or without an answer.
    func sheetClosed() {
        if let checked { passed.insert(checked.id) }
        checked = nil
        shownKey = keyPhoto
    }

    // MARK: - Events

    struct EventChoice {
        let paths: [String]
        /// `nil` when the person wants no album.
        let album: String?
        let edits: [PhotoEdit]
        /// The photos that the person leaves without the place of the event.
        let withoutPlace: [String]
    }

    func sharedDetails(of paths: [String]) async -> SharedDetails? {
        let answer: [SharedDetails]? = try? await daemon.folders.ask("findSharedDetails", ["groups": [paths]])
        return answer?.first
    }

    func refuse(_ event: PhotoEvent) {
        run { [self] in
            sheet = nil
            try await answerEvent(event.filePaths, isSameEvent: false, completesLast: false)
        }
    }

    func confirm(_ event: PhotoEvent, _ choice: EventChoice) {
        struct NewAlbum: Encodable, Sendable {
            let name: String
            let filePaths: [String]
            /// One undo takes back everything that this window did.
            let completesLast: Bool
        }
        run { [self] in
            let completed = Set(choice.edits.flatMap(\.paths)).count
            if !choice.edits.isEmpty {
                let outcome = await editor.save(choice.edits) { $0.photosCompleted($1) }
                // The reason is already shown, and the choices stay on the screen.
                guard outcome.updatedCount > 0 else { return }
            }
            // The album comes last: trying again after a failure never creates it twice.
            if let album = choice.album {
                let request = NewAlbum(name: album, filePaths: choice.paths, completesLast: !choice.edits.isEmpty)
                try await daemon.change("createAlbum", request)
                editor.say(text().albumCreated(album, photos: choice.paths.count, completed: completed))
            }
            sheet = nil
            var completesLast = !choice.edits.isEmpty || choice.album != nil
            try await daemon.refuse(choice.withoutPlace.map(Self.placeKey), completesLast: completesLast)
            completesLast = completesLast || !choice.withoutPlace.isEmpty
            if event.isConfirmed {
                await refresh()
            } else {
                try await answerEvent(choice.paths, isSameEvent: true, completesLast: completesLast)
            }
        }
    }

    /// These photos stay without a place, unless the person gives them one.
    func leaveWithoutPlace(_ event: PhotoEvent) { dismiss((event.place?.missing ?? []).map(Self.placeKey)) }

    /// Two rules can give a place to a photo. Refusing one refuses both.
    private static func placeKey(_ path: String) -> String { "pred_place:\(path)" }

    /// Keeps what the person said of these photos. They are not proposed as a group again.
    private func answerEvent(_ paths: [String], isSameEvent: Bool, completesLast: Bool) async throws {
        struct Answer: Encodable, Sendable {
            let filePaths: [String]
            let isSameEvent: Bool
            let completesLast: Bool
        }
        let answer = Answer(filePaths: paths, isSameEvent: isSameEvent, completesLast: completesLast)
        try await daemon.change("answerEvent", answer)
        await refresh()
    }

    // MARK: - Printed dates

    func printedDates(in folder: String) -> PrintedDatesFolder? {
        todo?.printedDates.first { $0.folderPath == folder }
    }

    /// One answer serves the whole folder, and changes which dates are shown everywhere.
    func trust(_ folder: PrintedDatesFolder, _ trust: PrintedDatesFolder.Trust?, order: PrintedDatesFolder.Order? = nil) {
        run { [self] in try await setTrust(folder, trust, order: order) }
    }

    private func setTrust(
        _ folder: PrintedDatesFolder, _ trust: PrintedDatesFolder.Trust?, order: PrintedDatesFolder.Order?
    ) async throws {
        struct Answer: Encodable, Sendable {
            let folderPath: String
            let trust: PrintedDatesFolder.Trust?
            let order: PrintedDatesFolder.Order?
        }
        let answer = Answer(folderPath: folder.folderPath, trust: trust, order: order ?? folder.knownOrder)
        try await daemon.change("setPrintedDatesChoice", answer)
        await refresh()
    }

    func date(_ folder: PrintedDatesFolder, _ days: [(date: String, paths: [String])]) {
        run { [self] in
            let edits = days.map { PhotoEdit(patch: MediaMetadataPatch(dateText: $0.date), paths: $0.paths) }
            let outcome = await editor.save(edits) { $0.datedAsPrinted($1) }
            guard outcome.updatedCount > 0 else { return }
            sheet = nil
            folder.trust == .yes ? await refresh() : try await setTrust(folder, .yes, order: nil)
        }
    }

    // MARK: - Suggestions

    func apply(_ edits: [PhotoEdit], notice: @escaping (AppText, Int) -> String) {
        run { [self] in
            await editor.save(edits, notice: notice)
            await refresh()
        }
    }

    /// The faces of people who already have a name, and almost surely theirs.
    var safeFaces: [FaceToName] { (todo?.faces ?? []).flatMap(\.faces).filter(\.isSafe) }

    func applySafe() {
        guard let found = todo?.suggestions else { return }
        let faces = safeFaces.map { FaceApprovalItemDTO(filePath: $0.filePath, faceRegion: $0.faceRegion) }
        let edits = found.dates.filter(\.isSafe).map(\.edit) + found.places.filter(\.isSafe).map(\.edit)
            + found.captions.filter(\.isSafe).map(\.edit)
        run { [self] in
            await editor.save(edits, naming: faces) { $0.suggestionsApplied($1) }
            await refresh()
        }
    }

    // MARK: - Duplicates

    /// What each merge would do. Nothing is written.
    func planMerges(_ groups: [CopiesToMerge]) async throws -> [MergePlan] {
        try await daemon.folders.ask("planDuplicateMerges", ["groups": groups])
    }

    /// They only come back with a new photo that looks the same.
    func keepAll(_ group: DuplicateGroup) { dismiss(group.members.map { "look_alike:\($0.filePath)" }) }

    // MARK: - Pictures to correct

    func rotate(_ group: FolderTodo.Rotation) {
        run { [self] in
            await editor.rotate(group.filePaths.compactMap(browser.photo), degreesClockwise: group.degrees)
            await refresh()
        }
    }

    /// Makes a copy of each faded photo. The originals do not change.
    func restore(_ photos: [FolderTodo.Faded]) {
        run { [self] in
            defer { restored = nil }
            for (index, photo) in photos.enumerated() {
                restored = (index, photos.count)
                _ = try await daemon.photos.saveRestoredCopy(of: photo.filePath, strength: ScanRestorationEngine.usualStrength)
            }
            editor.say(text().copiesRestored(photos.count))
            browser.reload()
            await refresh()
        }
    }

    func keepColors(_ photos: [FolderTodo.Faded]) { dismiss(photos.map { "color_cast:\($0.filePath)" }) }
}

/// An answer without anything to read.
struct CoreNothing: Decodable, Sendable {
    init(from decoder: any Decoder) throws {}
}
