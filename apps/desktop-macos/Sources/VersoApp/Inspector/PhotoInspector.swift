import Foundation
import Observation
import VersoMetadata
import VersoSystem

/// The details of the chosen photos, and what the person writes for them.
///
/// The shared core reads the dates, proposes what is missing and writes in the files. This class asks it
/// at the right time, and only keeps what the views show.
@MainActor
@Observable
final class PhotoInspector {
    private static let pause = Duration.milliseconds(100)
    private static let pauseBeforeEstimate = Duration.milliseconds(200)

    /// In the order of the screen.
    private(set) var photos: [MediaMetadataSummary] = []
    private(set) var suggestions = PhotoSuggestions()
    private(set) var estimate: DateEstimate?
    private(set) var births: [BirthProposals.Person] = []
    private(set) var eventPlace: EventPlace?
    /// Before this answer, no other place is proposed.
    private(set) var isEventPlaceKnown = false
    private(set) var similar: SimilarScene?
    /// The date and the place saved last, to use them again on other photos.
    private(set) var lastSaved: (paths: [String], date: String?, place: DraftPlace?)?
    private(set) var refused: Set<String> = []
    /// The core already has these answers, or not anymore.
    @ObservationIgnored private var settled: Set<String> = []
    /// These answers are being saved.
    @ObservationIgnored private var refusing: Set<String> = []
    private(set) var storyChoices = StoryChoices()
    private(set) var description: Description?

    let drafts: PhotoDrafts
    let editor: PhotoEditor
    let recorder: StoryRecorder
    let dates: DateReader
    let places: PlaceSearch
    let names: NameSearch
    let faces: FaceReview
    let describer: Describer

    @ObservationIgnored private let daemon: DaemonController
    @ObservationIgnored private let browser: PhotoBrowser
    @ObservationIgnored private let text: () -> AppText
    @ObservationIgnored private var observations: [@MainActor () -> Void] = []
    @ObservationIgnored private var asking: Task<Void, Never>?
    @ObservationIgnored private var estimating: Task<Void, Never>?
    @ObservationIgnored private var describing: Task<Void, Never>?
    /// What is being written in the photos, one change after the other.
    @ObservationIgnored private var saving: Task<Void, Never>?
    /// The photos that were just turned, as they are since then.
    @ObservationIgnored private var turned: [String: Int64] = [:]
    @ObservationIgnored private var areFacesOutdated = false
    @ObservationIgnored private var isShown = true

    init(
        daemon: DaemonController,
        browser: PhotoBrowser,
        text: @escaping () -> AppText,
        say: @escaping (_ notice: String, _ canUndo: Bool) -> Void,
        fail: @escaping (any Error) -> Void
    ) {
        self.daemon = daemon
        self.browser = browser
        self.text = text
        drafts = daemon.drafts
        describer = daemon.describer
        editor = PhotoEditor(photos: daemon.photos, text: text, say: say, fail: fail)
        recorder = StoryRecorder(daemon: daemon, fail: fail)
        dates = DateReader(folders: daemon.folders)
        places = PlaceSearch(folders: daemon.folders)
        names = NameSearch(exports: daemon.exports) { browser.people }
        faces = FaceReview(daemon: daemon, editor: editor) { browser.people }
        recorder.onStory = { [weak self] in self?.receive($0, about: $1, isVoiceKept: $2) }

        let choices = browser.changes.add { [weak self] in self?.follow($0) }
        let library = daemon.libraryChanges.add { [weak self] _ in
            // The person can have taken an answer back. The core knows the others, and says it soon.
            self?.settled = self?.refused.subtracting(self?.refusing ?? []) ?? []
            self?.recorder.readVoice()
            self?.ask()
        }
        let analyses = daemon.photoIndex.discoveries.add { [weak self] in
            self?.ask()
            self?.areFacesOutdated = true
            self?.lookForFaces()
        }
        let texts = drafts.changes.add { [weak self] in self?.readTypedDate() }
        let edits = daemon.photos.edits.add { [weak self] _ in
            self?.areFacesOutdated = true
            self?.lookForFaces()
        }
        observations = [choices.cancel, library.cancel, analyses.cancel, texts.cancel, edits.cancel]
        choosePhotos()
    }

    func close() {
        save()
        observations.forEach { $0() }
        observations = []
        [asking, estimating].forEach { $0?.cancel() }
        stopDescribing()
        recorder.close()
        faces.stop()
    }

    // MARK: - Chosen photos

    var paths: [String] { photos.map(\.filePath) }
    var single: MediaMetadataSummary? { photos.count == 1 ? photos[0] : nil }
    var isBesideLargePhoto: Bool { browser.isLarge }
    var pictures: [MediaMetadataSummary] { photos.filter { $0.mediaKind == .photo } }
    /// The stars that all the pictures have, or none.
    var stars: Int {
        let stars = Set(pictures.map { $0.rating ?? 0 })
        return stars.count == 1 ? stars.first ?? 0 : 0
    }

    var date: SharedValue { shared(\.date) }
    var place: SharedValue { shared(\.place) }
    var people: SharedValue { shared(\.people) }
    var caption: SharedValue { SharedValue(photos.map { $0.caption?.trimmingCharacters(in: .whitespacesAndNewlines) }) }

    private func shared(_ detail: (PhotoDescription) -> String?) -> SharedValue {
        let text = text()
        return SharedValue(photos.map { detail(PhotoDescription(photo: $0, text: text)) })
    }

    private func follow(_ change: PhotoBrowser.Change) {
        // The copies of a photo of another folder are not offered here.
        if let similar, similar.ruleID != browser.source?.ruleID || similar.subfolder != browser.openSubfolder {
            self.similar = nil
        }
        switch change {
        case .selection: choosePhotos()
        case .photos, .details:
            guard browser.selectedPhotos != photos else { break }
            choosePhotos()
        case .options, .large: break
        }
        faces.choose(browser.source?.isAlbum == false ? browser.source?.ruleID : nil, subfolder: browser.openSubfolder)
    }

    private func choosePhotos() {
        let (previous, chosen) = (photos, browser.selectedPhotos)
        photos = chosen
        if Set(previous.map(\.filePath)) != Set(paths) {
            // A text for one photo is saved with it. For several, choosing one more or one less keeps the
            // text on the screen. A photo that left the screen was not taken out by the person: its text
            // stays, and the core moves it with its name.
            let before = previous.map(\.filePath)
            if before.count == 1 {
                save(before[0])
            } else if !drafts.fields(for: before).isEmpty, Self.isSameChoice(before, paths),
                      Set(browser.shownPaths).isSuperset(of: before) {
                drafts.carry(from: before, to: paths)
            }
            forgetAnswers()
            recorder.choose(single?.mediaKind == .photo ? single?.filePath : nil)
            places.look(for: "")
            names.look(for: "")
            readTypedDate()
        }
        ask()
        lookForFaces()
    }

    /// More photos, or one less: a click on one photo of a group is another choice, and the text then waits
    /// with the group.
    static func isSameChoice(_ before: [String], _ after: [String]) -> Bool {
        let kept = Set(after).intersection(before).count
        return kept == before.count || (after.count > 1 && kept == after.count && kept == before.count - 1)
    }

    func deselect() { browser.select([], reveals: true) }

    /// Chooses the photos of a waiting text again, without the ones that left the folder.
    func choose(_ draft: PhotoDrafts.Draft) {
        let present = draft.filePaths.filter { browser.photo($0) != nil }
        drafts.carry(from: draft.filePaths, to: present)
        browser.select(Set(present), reveals: true)
    }

    // MARK: - Answers of the core

    private func forgetAnswers() {
        suggestions = PhotoSuggestions()
        storyChoices = StoryChoices()
        stopDescribing()
        estimate = nil
        births = []
        eventPlace = nil
        isEventPlaceKnown = false
    }

    /// Asks again what could fill the empty fields. Moving quickly from photo to photo asks nothing.
    func ask() {
        asking?.cancel()
        estimating?.cancel()
        guard !photos.isEmpty, let source = browser.source else { return }
        let (chosen, paths, settled) = (photos, paths, settled)
        asking = Task {
            try? await Task.sleep(for: Self.pause)
            guard !Task.isCancelled else { return }
            async let found = suggestions(for: paths, in: source)
            async let place = eventPlace(of: chosen)
            let (latest, event) = await (found, place)
            guard !Task.isCancelled else { return }
            if let latest {
                suggestions = latest
                refused.subtract(settled)
            }
            eventPlace = event
            isEventPlaceKnown = true
        }
        guard let photo = single, photo.isLocalPhoto, !photo.hasDate else {
            estimate = nil
            return
        }
        estimating = Task {
            try? await Task.sleep(for: Self.pauseBeforeEstimate)
            guard !Task.isCancelled else { return }
            let found: DateEstimate? = try? await daemon.folders.ask("estimatePhotoDate", ["filePath": photo.filePath])
            guard !Task.isCancelled else { return }
            estimate = found
            let unknown = (found?.people ?? []).filter { $0.birthYear == nil }.map(\.name)
            guard !unknown.isEmpty,
                  let answer = try? await daemon.exports.findBirthYears(BirthYearsRequest(names: unknown)),
                  let proposals = try? JSONDecoder().decode(BirthProposals.self, from: Data(answer.text.utf8)),
                  !Task.isCancelled else { return }
            births = proposals.people
        }
    }

    private func suggestions(for paths: [String], in source: PhotoBrowser.Source) async -> PhotoSuggestions? {
        struct Request: Encodable, Sendable {
            let ruleID: String
            let relativeSubfolderPath: String?
            let filePaths: [String]
        }
        let request = Request(
            ruleID: source.ruleID, relativeSubfolderPath: browser.openSubfolder, filePaths: paths
        )
        return try? await daemon.folders.ask("suggestPhotoDetails", request)
    }

    private func eventPlace(of photos: [MediaMetadataSummary]) async -> EventPlace? {
        guard photos.allSatisfy({ $0.isLocalPhoto && !$0.hasPlace }) else { return nil }
        return try? await daemon.folders.ask("findEventPlace", ["filePaths": photos.map(\.filePath)])
    }

    /// Nothing is asked while another screen is in its place.
    func show(_ isShown: Bool) {
        guard isShown != self.isShown else { return }
        self.isShown = isShown
        lookForFaces()
    }

    /// The faces are only shown when no photo is chosen. The overview finds its own.
    private func lookForFaces() {
        guard areFacesOutdated, isShown, photos.isEmpty else { return }
        areFacesOutdated = false
        faces.read()
    }

    // MARK: - Proposals

    /// A refused one leaves at once, before the core answers again.
    private func open<Proposal>(_ proposal: Proposal?, _ key: KeyPath<Proposal, String>) -> Proposal? {
        proposal.flatMap { refused.contains($0[keyPath: key]) ? nil : $0 }
    }

    var rotation: PhotoSuggestions.Rotation? {
        guard let rotation = open(suggestions.rotation, \.dismissKey),
              let photo = photos.first(where: { $0.filePath == rotation.filePath }),
              turned[photo.filePath] != photo.modifiedAtUnixMs else { return nil }
        return rotation
    }

    private var needsDate: Bool { date == .missing && isBlank(fields.date) }
    private var needsPlace: Bool { place == .missing && fields.place == nil }
    private var needsCaption: Bool { caption == .missing && isBlank(fields.caption) }

    /// The most certain date: from the photo itself, its name or its roll.
    var proposedDate: PhotoSuggestions.Date? { needsDate ? open(suggestions.date, \.dismissKey) : nil }
    var neighborDate: PhotoSuggestions.NeighborDate? {
        needsDate && proposedDate == nil ? suggestions.neighborDate : nil
    }
    var proposedEstimate: DateEstimate? {
        guard needsDate, proposedDate == nil, neighborDate == nil,
              let estimate = open(estimate, \.dismissKey), !estimate.isEmpty else { return nil }
        return estimate
    }
    var proposedEventPlace: EventPlace? { needsPlace ? eventPlace : nil }
    var neighborPlace: PlaceSuggestion? {
        needsPlace && isEventPlaceKnown && eventPlace == nil ? suggestions.neighborPlace?.place : nil
    }
    var textOnBack: PhotoSuggestions.Caption? { open(suggestions.textOnBack, \.dismissKey) }
    var proposedCaption: PhotoSuggestions.Caption? {
        needsCaption && textOnBack == nil ? open(suggestions.caption, \.dismissKey) : nil
    }
    /// The faces of the picture, those that the analysis found too.
    var portraits: [FaceRegion] {
        guard let single, single.mediaKind == .photo else { return [] }
        return suggestions.faces ?? single.faceRegions
    }
    /// A text that waits for a group with one of these photos.
    var waitingGroup: PhotoDrafts.Draft? { fields.isEmpty ? drafts.group(with: paths) : nil }

    func refuse(_ key: String) {
        refused.insert(key)
        refusing.insert(key)
        settled.remove(key)
        Task {
            defer { refusing.remove(key) }
            do {
                try await daemon.refuse([key])
            } catch {
                refused.remove(key)
                editor.fail(error)
            }
            ask()
        }
    }

    // MARK: - Fields

    var fields: DraftFields { drafts.fields(for: paths) }

    private func write(_ change: (inout DraftFields) -> Void) {
        var fields = fields
        change(&fields)
        drafts.set(fields, for: paths)
    }

    private func isBlank(_ text: String?) -> Bool {
        text?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty != false
    }

    /// Shows the date that the photos have. Emptying the field removes it.
    var typedDate: String {
        get { fields.date ?? date.only }
        set { write { $0.date = Self.typed(newValue, over: date) } }
    }

    /// An answer that is complete: one photo takes it at once.
    func use(date: String) {
        typedDate = date
        save()
    }

    /// Shows the place that the photos have, like the date.
    var typedPlace: String {
        get { fields.place?.query ?? place.only }
        set {
            guard newValue != typedPlace else { return }
            write { $0.place = Self.typed(newValue, over: place).map(DraftPlace.init(query:)) }
            places.look(for: newValue)
        }
    }

    func choose(_ place: PlaceSuggestion) {
        write { $0.place = DraftPlace(place) }
        places.look(for: "")
        save()
    }

    func clearPlace() { write { $0.place = nil } }

    /// Shows the names that the photos have. Emptying the field removes them.
    var typedPeople: String {
        get { fields.people ?? people.only }
        set {
            // The field also gives back a name that was just chosen.
            guard newValue != typedPeople else { return }
            write { $0.people = Self.typed(newValue, over: people) }
            names.look(for: Self.lastName(in: newValue))
        }
    }

    /// Completes the name after the last comma.
    func choose(_ name: String) {
        let before = typedPeople.split(separator: ",", omittingEmptySubsequences: false).dropLast()
        let names = before.map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty } + [name]
        typedPeople = names.joined(separator: ", ")
        self.names.look(for: "")
        save()
    }

    func use(caption: String) {
        typedCaption = caption
        save()
    }

    private static func lastName(in text: String) -> String {
        let last = text.split(separator: ",", omittingEmptySubsequences: false).last ?? ""
        return last.trimmingCharacters(in: .whitespaces)
    }

    var typedCaption: String {
        get { fields.caption ?? caption.only }
        set { write { $0.caption = Self.typed(newValue, over: caption) } }
    }

    /// `nil` when nothing changes: the same text, or an empty field over different ones.
    private static func typed(_ text: String, over current: SharedValue) -> String? {
        text == current.only ? nil : text
    }

    var readDate: DateReader.Answer { dates.answer }

    private func readTypedDate() { dates.read(fields.date ?? "") }

    func useLastSaved() {
        guard let lastSaved else { return }
        write {
            if let date = lastSaved.date { $0.date = date }
            if let place = lastSaved.place { $0.place = place }
        }
        save()
    }

    func discard() { drafts.set(DraftFields(), for: paths) }

    // MARK: - Saving

    /// Names typed for photos that show different people are added to those of each photo.
    private var patch: MediaMetadataPatch? {
        if case .mixed = people { fields.patch(addingPeople: true) } else { fields.patch }
    }

    /// Saving the rest would lose a date that Verso cannot read.
    var canApply: Bool {
        guard !editor.isBusy, !photos.isEmpty, patch != nil else { return false }
        return readDate.canSave
    }

    /// Several photos wait for a button that says how many they are: a mistake there is wide.
    func apply() async {
        await saving?.value
        guard canApply, let patch else { return }
        await write(patch, from: fields, in: paths, date: dates.answer.date)
    }

    /// One photo is saved when the person leaves a field, chooses an answer or goes to another photo.
    func save() {
        if let single { save(single.filePath) }
    }

    private func save(_ path: String) {
        guard !drafts.fields(for: [path]).isEmpty else { return }
        let before = saving
        saving = Task {
            await before?.value
            let typed = drafts.fields(for: [path])
            // A photo with a new name takes its text there.
            guard !typed.isEmpty, FileManager.default.fileExists(atPath: path) else { return }
            var (ready, left) = (typed, DraftFields())
            var date: TypedDate?
            if let text = typed.date, !isBlank(text) {
                date = await dates.understand(text)
                // The rest is saved. The date stays in its field, with what Verso says about it.
                if date == nil { (ready.date, left.date) = (nil, text) }
            }
            guard let patch = ready.patch else { return drafts.forget([path], saved: typed, but: left) }
            await write(patch, from: typed, but: left, in: [path], date: date)
        }
    }

    /// Ends what is being saved, before the app closes.
    func finishSaving() async {
        save()
        await saving?.value
    }

    private func write(
        _ patch: MediaMetadataPatch, from fields: DraftFields, but left: DraftFields = DraftFields(),
        in paths: [String], date: TypedDate?
    ) async {
        let place = fields.place?.label ?? ""
        remember(fields, of: paths, hasDate: date != nil)
        let outcome = await editor.save(patch, in: paths) { $0.savedNotice($1) }
        if outcome.isComplete {
            drafts.forget(paths, saved: fields, but: left)
        }
        if outcome.updatedCount > 0 {
            let label = [date?.displayLabel ?? "", place].filter { !$0.isEmpty }
            lookForSimilar(to: paths, patch, label: label.joined(separator: " · "))
        }
    }

    /// One photo saves its date and its place apart, so they add up. An erased one is not used again.
    private func remember(_ fields: DraftFields, of paths: [String], hasDate: Bool) {
        let before = lastSaved.flatMap { $0.paths == paths ? $0 : nil }
        let date = fields.date == nil ? before?.date : (hasDate ? fields.date : nil)
        let place = fields.place == nil ? before?.place : fields.place.flatMap { isBlank($0.query) ? nil : $0 }
        if date != nil || place != nil {
            lastSaved = (paths, date, place)
        } else if before != nil {
            lastSaved = nil
        }
    }

    var canGoToNext: Bool { nextPhoto(after: Set(paths)) != nil }

    /// What was typed is saved on the way.
    func goToNext() {
        if let next = nextPhoto(after: Set(paths)) { browser.select([next], reveals: true) }
    }

    /// The photo after the saved ones, first one that still misses a date or a place.
    private func nextPhoto(after saved: Set<String>) -> String? {
        let shown = browser.shownPaths
        let last = shown.lastIndex(where: saved.contains) ?? -1
        let after = shown.dropFirst(last + 1)
        let isIncomplete = { (path: String) in
            self.browser.photo(path).map { !$0.hasDate || !$0.hasPlace } == true
        }
        return after.first(where: isIncomplete) ?? after.first ?? shown.first { !saved.contains($0) }
    }

    /// Photos of the same scene that miss the same date or place.
    private func lookForSimilar(to saved: [String], _ patch: MediaMetadataPatch, label: String) {
        var copied = MediaMetadataPatch()
        func filled(_ name: String?) -> String? { name?.isEmpty == false ? name : nil }
        (copied.dateText, copied.placeText) = (filled(patch.dateText), filled(patch.placeText))
        (copied.gps, copied.sublocation) = (patch.gps, filled(patch.sublocation))
        (copied.city, copied.state, copied.country) = (filled(patch.city), filled(patch.state), filled(patch.country))
        let hasDate = copied.dateText != nil
        let hasPlace = copied.placeText != nil || copied.gps != nil || copied.city != nil || copied.sublocation != nil
        guard let source = browser.source, let first = saved.first, hasDate || hasPlace else { return }
        let subfolder = browser.openSubfolder
        Task {
            // The save itself worked: without an answer there is nothing more to offer.
            guard let answer = try? await daemon.photoIndex.findSimilarPhotos(
                to: first, ruleID: source.ruleID, subfolder: subfolder, maxResults: 24, minSimilarityPct: 74
            ), let found = try? JSONDecoder().decode(SimilarScene.Answer.self, from: Data(answer.text.utf8)),
                source == browser.source else { return }
            let others = found.matches.filter { !saved.contains($0.filePath) }
            // A photo keeps the date or the place that it has.
            var (date, place) = (MediaMetadataPatch(), copied)
            date.dateText = copied.dateText
            place.dateText = nil
            let edits = [
                PhotoEdit(patch: date, paths: hasDate ? others.filter { !$0.hasDate }.map(\.filePath) : []),
                PhotoEdit(patch: place, paths: hasPlace ? others.filter { !$0.hasPlace }.map(\.filePath) : []),
            ].filter { !$0.paths.isEmpty }
            similar = edits.isEmpty ? nil : SimilarScene(
                ruleID: source.ruleID, subfolder: subfolder, edits: edits, label: label
            )
        }
    }

    /// The date or the place that was copied is not there anymore.
    func forgetSimilar() { similar = nil }

    func applyToSimilar() async {
        guard let scene = similar else { return }
        let outcome = await editor.save(scene.edits) { $0.savedNotice($1) }
        if outcome.updatedCount > 0 { similar = nil }
    }

    /// The next save does not offer these photos again.
    func dismissSimilar() {
        guard let scene = similar else { return }
        similar = nil
        Task { try? await daemon.refuse(scene.filePaths.map { "similar_scene:\($0)" }) }
    }

    // MARK: - Picture

    func rate(_ stars: Int) {
        let photos = photos
        Task { await editor.rate(photos, stars: stars) }
    }

    /// Makes every photo a favorite, or none of them when they all are already.
    func toggleFavorite() {
        let (photos, areFavorites) = (photos, stars == PhotoDescription.mostStars)
        Task { await editor.makeFavorites(photos, !areFavorites) }
    }

    func rotate(degreesClockwise: Int) {
        let photos = photos
        Task {
            guard let outcome = await editor.rotate(photos, degreesClockwise: degreesClockwise),
                  outcome.updatedCount > 0 else { return }
            for photo in photos { turned[photo.filePath] = browser.photo(photo.filePath)?.modifiedAtUnixMs }
        }
    }

    func splitScan() {
        guard let photo = single else { return }
        Task { await editor.splitScan(photo.filePath) }
    }

    // MARK: - People

    /// A year of birth or of death, or `nil` to forget it. It makes the estimates more precise.
    func saveYear(_ command: String, of name: String, _ year: Int?) {
        struct LifeYear: Encodable, Sendable {
            let name: String
            let year: Int?
        }
        change(command, LifeYear(name: name, year: year))
    }

    func removeVoice() {
        guard let photo = single else { return }
        change("removePhotoVoice", ["filePath": photo.filePath]) { [text, editor] in editor.say(text().voiceRemoved, canUndo: true) }
    }

    private func change(
        _ command: String, _ payload: some Encodable & Sendable, then done: @escaping () -> Void = {}
    ) {
        Task {
            do {
                try await daemon.change(command, payload)
                done()
            } catch {
                editor.fail(error)
            }
        }
    }

    // MARK: - Description

    /// A sentence that Verso proposes about the photo, or how far it is.
    enum Description: Equatable {
        case working
        case found(caption: String, completed: String?)
        /// Verso has nothing sure enough to say.
        case nothing
    }

    /// The model looks at one picture at a time, which must be on this Mac.
    var canDescribe: Bool { single?.isLocalPhoto == true }

    func describe() {
        guard let photo = single, description != .working else { return }
        struct Request: Encodable, Sendable {
            let filePath: String
            let people: [String]
            let place: String
            let caption: String
        }
        let request = Request(
            filePath: photo.filePath, people: DraftFields.names(in: typedPeople),
            place: fields.place?.label ?? "", caption: typedCaption
        )
        description = .working
        describing = Task {
            do {
                let found: DescribedPhoto = try await daemon.folders.ask("describePhoto", request)
                guard !Task.isCancelled else { return }
                description = found.caption.map { .found(caption: $0, completed: found.completedCaption) } ?? .nothing
            } catch {
                guard !Task.isCancelled else { return }
                description = nil
                editor.fail(error)
            }
        }
    }

    /// Also leaves a proposal aside.
    func stopDescribing() {
        let isWorking = description == .working
        describing?.cancel()
        description = nil
        guard isWorking else { return }
        let folders = daemon.folders
        Task { _ = try? await folders.forward("stopDescribing", payload: "{}") }
    }

    func useDescription(_ caption: String) {
        use(caption: caption)
        description = nil
    }

    // MARK: - Voice

    private func receive(_ story: String, about path: String, isVoiceKept: Bool) {
        let text = text()
        guard !story.isEmpty else {
            if isVoiceKept { editor.say(text.voiceKept) }
            return
        }
        guard let photo = browser.photo(path) else { return }
        let chosen = [path]
        let details = PhotoDescription(photo: photo, text: text)
        let present = (
            date: SharedValue([details.date]), place: SharedValue([details.place]), people: SharedValue([details.people])
        )
        let written = drafts.fields(for: chosen)
        let caption = photo.caption?.trimmingCharacters(in: .whitespacesAndNewlines)
        let known = KnownDetails(
            people: DraftFields.names(in: written.people ?? present.people.only),
            caption: written.caption ?? caption ?? ""
        )
        Task {
            struct Request: Encodable, Sendable {
                let text: String
                let knownPeople: [String]
                let photo: KnownDetails
            }
            do {
                let request = Request(text: story, knownPeople: browser.people, photo: known)
                let sorted: SortedStory = try await daemon.folders.ask("readStory", request)
                // The story belongs to the photo that it is about, even when another one is chosen now.
                let choices = fill(chosen, with: sorted, present, caption: known.caption)
                if chosen == paths {
                    storyChoices = choices
                    readTypedDate()
                    saveStory()
                } else {
                    save(path)
                }
                editor.say(isVoiceKept ? text.voiceKeptWithStory : text.storyReady)
            } catch {
                editor.fail(error)
            }
        }
    }

    private struct KnownDetails: Encodable, Sendable {
        let people: [String]
        let caption: String
    }

    /// Fills the story and what the photos do not say yet. Returns what the person must decide.
    private func fill(
        _ paths: [String], with story: SortedStory,
        _ present: (date: SharedValue, place: SharedValue, people: SharedValue), caption: String
    ) -> StoryChoices {
        var choices = StoryChoices(story: story.storyText)
        guard !story.storyText.isEmpty else { return choices }
        var fields = drafts.fields(for: paths)
        fields.caption = story.completedCaption ?? story.storyText
        if story.completedCaption != nil { choices.caption = caption }
        if isBlank(fields.date), let date = story.dateText {
            if present.date == .missing { fields.date = date } else if date != present.date.only { choices.date = date }
        }
        if fields.place == nil, let place = story.draftPlace {
            if present.place == .missing {
                fields.place = place
            } else if place.label != present.place.only {
                choices.place = place
            }
        }
        // Different people in each photo stay there: one list would replace them all.
        var haveSamePeople = true
        if case .mixed = present.people { haveSamePeople = false }
        if haveSamePeople, !story.people.isEmpty {
            fields.people = Self.typed(story.people.joined(separator: ", "), over: present.people)
        }
        drafts.set(fields, for: paths)
        return choices
    }

    /// Nothing is written before the last answer.
    private func saveStory() {
        if storyChoices.isEmpty { save() }
    }

    func useStoryOnly() {
        typedCaption = storyChoices.story
        storyChoices.caption = nil
        saveStory()
    }

    func keepCaptionFromBefore() {
        typedCaption = storyChoices.caption ?? typedCaption
        storyChoices.caption = nil
        saveStory()
    }

    func useStoryDate() {
        typedDate = storyChoices.date ?? typedDate
        storyChoices.date = nil
        saveStory()
    }

    func useStoryPlace() {
        write { $0.place = storyChoices.place }
        storyChoices.place = nil
        saveStory()
    }

    func ignoreStoryDate() {
        storyChoices.date = nil
        saveStory()
    }

    func ignoreStoryPlace() {
        storyChoices.place = nil
        saveStory()
    }
}
