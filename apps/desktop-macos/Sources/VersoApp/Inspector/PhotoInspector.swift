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
    enum ReadDate: Equatable {
        case nothing
        /// The core did not answer yet.
        case reading
        case date(TypedDate)
        case unreadable
    }

    private static let pause = Duration.milliseconds(100)
    private static let pauseBeforeEstimate = Duration.milliseconds(200)
    private static let pauseBetweenAnalyses = Duration.seconds(5)

    /// In the order of the screen.
    private(set) var photos: [MediaMetadataSummary] = []
    private(set) var readDate = ReadDate.nothing
    private(set) var suggestions = PhotoSuggestions()
    private(set) var estimate: DateEstimate?
    private(set) var births: [BirthProposals.Person] = []
    private(set) var eventPlace: EventPlace?
    /// Before this answer, no other place is proposed.
    private(set) var isEventPlaceKnown = false
    private(set) var similar: SimilarScene?
    /// The date and the place saved last, to use them again on other photos.
    private(set) var lastSaved: (date: String?, place: DraftPlace?)?
    private(set) var refused: Set<String> = []

    let drafts: PhotoDrafts
    let editor: PhotoEditor
    let recorder: StoryRecorder
    let places: PlaceSearch
    let names: NameSearch
    let faces: FaceReview

    @ObservationIgnored private let daemon: DaemonController
    @ObservationIgnored private let browser: PhotoBrowser
    @ObservationIgnored private let text: () -> AppText
    @ObservationIgnored private var observations: [@MainActor () -> Void] = []
    @ObservationIgnored private var asking: Task<Void, Never>?
    @ObservationIgnored private var estimating: Task<Void, Never>?
    @ObservationIgnored private var readingDate: Task<Void, Never>?
    @ObservationIgnored private var dateText: String?
    /// The photos that were just turned, as they are since then.
    @ObservationIgnored private var turned: [String: Int64] = [:]
    @ObservationIgnored private var lastAnalysis = ContinuousClock.now
    @ObservationIgnored private var areFacesOutdated = false

    init(
        daemon: DaemonController,
        browser: PhotoBrowser,
        text: @escaping () -> AppText,
        say: @escaping (String) -> Void,
        fail: @escaping (any Error) -> Void
    ) {
        self.daemon = daemon
        self.browser = browser
        self.text = text
        drafts = daemon.drafts
        editor = PhotoEditor(photos: daemon.photos, text: text, say: say, fail: fail)
        recorder = StoryRecorder(daemon: daemon, fail: fail)
        places = PlaceSearch(folders: daemon.folders)
        names = NameSearch(exports: daemon.exports) { browser.people }
        faces = FaceReview(daemon: daemon, editor: editor) { browser.people }
        recorder.onStory = { [weak self] in self?.receive($0, isVoiceKept: $1) }

        let choices = browser.changes.add { [weak self] in self?.follow($0) }
        let library = daemon.libraryChanges.add { [weak self] _ in
            self?.recorder.readVoice()
            self?.ask()
        }
        let analyses = daemon.photoIndex.progressChanges.add { [weak self] in self?.follow($0) }
        let texts = drafts.changes.add { [weak self] in self?.readTypedDate() }
        let edits = daemon.photos.edits.add { [weak self] _ in
            self?.areFacesOutdated = true
            self?.lookForFaces()
        }
        observations = [choices.cancel, library.cancel, analyses.cancel, texts.cancel, edits.cancel]
        choosePhotos()
    }

    func close() {
        observations.forEach { $0() }
        observations = []
        [asking, estimating, readingDate].forEach { $0?.cancel() }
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
            // Choosing one more photo, or one less, keeps the text on the screen. When a photo was renamed
            // or moved, the core does it.
            if previous.allSatisfy({ browser.photo($0.filePath) != nil }) {
                drafts.carry(from: previous.map(\.filePath), to: paths)
            }
            forgetAnswers()
            recorder.choose(single?.mediaKind == .photo ? single?.filePath : nil)
            places.look(for: "", language: daemon.language)
            names.look(for: "")
            readTypedDate()
        }
        ask()
        lookForFaces()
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
        let (chosen, paths) = (photos, paths)
        asking = Task {
            try? await Task.sleep(for: Self.pause)
            guard !Task.isCancelled else { return }
            async let found = suggestions(for: paths, in: source)
            async let place = eventPlace(of: chosen)
            let (latest, event) = await (found, place)
            guard !Task.isCancelled else { return }
            if let latest { suggestions = latest }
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

    /// The analysis of the photos finds new clues while it runs.
    private func follow(_ progress: AIIndexProgressEventDTO) {
        let now = ContinuousClock.now
        guard !progress.isIndexing || now - lastAnalysis > Self.pauseBetweenAnalyses else { return }
        lastAnalysis = now
        ask()
        areFacesOutdated = true
        lookForFaces()
    }

    /// The faces are only shown when no photo is chosen.
    private func lookForFaces() {
        guard areFacesOutdated, photos.isEmpty else { return }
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
    /// A text that waits for a group with one of these photos.
    var waitingGroup: PhotoDrafts.Draft? { fields.isEmpty ? drafts.group(with: paths) : nil }

    func refuse(_ key: String) {
        refused.insert(key)
        Task {
            _ = try? await daemon.photoIndex.dismissSuggestions([key])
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

    var typedDate: String {
        get { fields.date ?? "" }
        set { write { $0.date = newValue.isEmpty ? nil : newValue } }
    }

    var typedPlace: String {
        get { fields.place?.query ?? "" }
        set {
            guard newValue != typedPlace else { return }
            write { $0.place = newValue.isEmpty ? nil : DraftPlace(query: newValue) }
            places.look(for: newValue, language: daemon.language)
        }
    }

    func choose(_ place: PlaceSuggestion) {
        write { $0.place = DraftPlace(place) }
        places.look(for: "", language: daemon.language)
    }

    func clearPlace() { write { $0.place = nil } }

    /// Shows the names that the photos have. Emptying the field removes them.
    var typedPeople: String {
        get { fields.people ?? people.only }
        set {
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

    private func readTypedDate() {
        let text = fields.date
        guard text != dateText else { return }
        dateText = text
        readingDate?.cancel()
        guard !isBlank(text), let text else { return readDate = .nothing }
        readDate = .reading
        readingDate = Task {
            let dates: [TypedDate?]? = try? await daemon.folders.ask("readDates", ["texts": [text]])
            guard !Task.isCancelled else { return }
            readDate = dates?.first.flatMap { $0 }.map(ReadDate.date) ?? .unreadable
        }
    }

    func useLastSaved() {
        guard let lastSaved else { return }
        write {
            if let date = lastSaved.date { $0.date = date }
            if let place = lastSaved.place { $0.place = place }
        }
    }

    func discard() { drafts.set(DraftFields(), for: paths) }

    // MARK: - Saving

    /// Saving the rest would lose a date that Verso cannot read.
    var canApply: Bool {
        guard !editor.isBusy, !photos.isEmpty, fields.patch != nil else { return false }
        return switch readDate {
        case .nothing, .date: true
        case .reading, .unreadable: false
        }
    }

    func apply(thenNext: Bool) async {
        guard canApply, let patch = fields.patch else { return }
        let (saved, fields) = (paths, fields)
        // Once it is saved, a photo can leave the list, for example when it only shows undated ones.
        let next = thenNext ? nextPhoto(after: Set(saved)) : nil
        var label: [String] = []
        if case let .date(date) = readDate { label.append(date.displayLabel) }
        if let place = fields.place?.label, !place.isEmpty { label.append(place) }

        let outcome = await editor.save(patch, in: saved) { $0.savedNotice($1) }
        if outcome.isComplete {
            if fields.date != nil || fields.place != nil { lastSaved = (fields.date, fields.place) }
            drafts.forget(saved, saved: fields)
        }
        if outcome.updatedCount > 0 {
            lookForSimilar(to: saved, patch, label: label.joined(separator: " · "))
        }
        if outcome.isComplete, let next { browser.select([next], reveals: true) }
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
        copied.dateText = patch.dateText
        (copied.gps, copied.sublocation) = (patch.gps, patch.sublocation)
        func filled(_ name: String?) -> String? { name?.isEmpty == false ? name : nil }
        (copied.city, copied.state, copied.country) = (filled(patch.city), filled(patch.state), filled(patch.country))
        let hasDate = copied.dateText != nil
        let hasPlace = copied.gps != nil || copied.city != nil || copied.sublocation != nil
        guard let source = browser.source, let first = saved.first, hasDate || hasPlace else { return }
        let subfolder = browser.openSubfolder
        Task {
            // The save itself worked: without an answer there is nothing more to offer.
            guard let answer = try? await daemon.photoIndex.findSimilarPhotos(
                to: first, ruleID: source.ruleID, subfolder: subfolder, maxResults: 24, minSimilarityPct: 74
            ), let found = try? JSONDecoder().decode(SimilarScene.Answer.self, from: Data(answer.text.utf8)),
                source == browser.source else { return }
            let matches = found.matches.filter {
                !saved.contains($0.filePath) && ((hasDate && !$0.hasDate) || (hasPlace && !$0.hasPlace))
            }
            similar = matches.isEmpty ? nil : SimilarScene(filePaths: matches.map(\.filePath), patch: copied, label: label)
        }
    }

    func applyToSimilar() async {
        guard let scene = similar else { return }
        let outcome = await editor.save(scene.patch, in: scene.filePaths) { $0.savedNotice($1) }
        if outcome.updatedCount > 0 { similar = nil }
    }

    func dismissSimilar() { similar = nil }

    // MARK: - Picture

    func rate(_ stars: Int) {
        let photos = photos
        Task { await editor.rate(photos, stars: stars) }
    }

    /// Makes every photo a favorite, or none of them when they all are already.
    func toggleFavorite() { rate(stars == PhotoDescription.mostStars ? 0 : PhotoDescription.mostStars) }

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
        change("removePhotoVoice", ["filePath": photo.filePath]) { [text, editor] in editor.say(text().voiceRemoved) }
    }

    private func change(
        _ command: String, _ payload: some Encodable & Sendable, then done: @escaping () -> Void = {}
    ) {
        Task {
            do {
                let json = String(decoding: try JSONEncoder().encode(payload), as: UTF8.self)
                _ = try await daemon.folders.forwardChange(command, payload: json)
                daemon.folders.pushSnapshot()
                done()
            } catch {
                editor.fail(error)
            }
        }
    }

    // MARK: - Voice

    private func receive(_ story: String, isVoiceKept: Bool) {
        let text = text()
        guard !story.isEmpty else {
            if isVoiceKept { editor.say(text.voiceKept) }
            return
        }
        let chosen = paths
        Task {
            struct Request: Encodable, Sendable {
                let text: String
                let knownPeople: [String]
            }
            do {
                let request = Request(text: story, knownPeople: browser.people)
                let sorted: SortedStory = try await daemon.folders.ask("readStory", request)
                // The story belongs to the photo that it is about, even when another one is chosen now.
                fill(chosen, with: sorted)
                if chosen == paths { readTypedDate() }
                editor.say(isVoiceKept ? text.voiceKeptWithStory : text.storyReady)
            } catch {
                editor.fail(error)
            }
        }
    }

    /// Fills the story, and the fields that are still empty.
    private func fill(_ paths: [String], with story: SortedStory) {
        guard !story.storyText.isEmpty else { return }
        var fields = drafts.fields(for: paths)
        fields.caption = story.storyText
        if isBlank(fields.date) { fields.date = story.dateText }
        if fields.place == nil {
            fields.place = story.place.map { DraftPlace($0) } ?? story.placeText.map { DraftPlace(query: $0) }
        }
        if isBlank(fields.people), !story.people.isEmpty { fields.people = story.people.joined(separator: ", ") }
        drafts.set(fields, for: paths)
    }
}
