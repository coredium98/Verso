import Foundation
import Observation
import VersoMetadata
import VersoSystem

/// The photos of the open folder or album, as the window shows them, and the ones that are chosen.
///
/// The shared core filters and sorts them. The views only show this state and send back what a
/// person chose.
@MainActor
@Observable
final class PhotoBrowser {
    struct Source: Equatable {
        let ruleID: String
        let relativePath: String?
        /// The name of the watched folder, or of the album.
        let name: String
        let isAlbum: Bool
        /// Only these photos of the folder.
        var part: FolderPart?

        /// Whether both show photos of the same list.
        fileprivate func hasSameFiles(as other: Source?) -> Bool {
            ruleID == other?.ruleID && relativePath == other?.relativePath
        }
    }

    enum Layout: String, CaseIterable {
        case grid
        case list
    }

    enum Change: Equatable {
        /// Other photos, or another order.
        case photos
        /// The same photos, with other details.
        case details
        /// `reveals` when the choice was not made in the photos themselves.
        case selection(reveals: Bool)
        /// The layout, the size, the search or the order.
        case options
        /// One photo fills the place of the others, or they are back.
        case large
    }

    static let tileSizes = 100.0...300.0

    private(set) var source: Source?
    private(set) var isLoading = false
    /// The files that are new to Verso are still being read: what they miss is not known.
    private(set) var isReadingDetails = false
    private(set) var sections: [PhotoView.Section] = []
    private(set) var counts = PhotoView.Counts()
    private(set) var selection: Set<String> = []
    /// The chosen photo fills the place of the others.
    private(set) var isLarge = false
    private(set) var search = PhotoSearch()
    /// The search also looks around the open subfolder.
    private(set) var searchesWholeFolder = false
    private(set) var sort: PhotoSort
    private(set) var isDescending: Bool
    private(set) var layout: Layout
    private(set) var tileSize: Double
    /// Something was typed for these photos and is not saved.
    private(set) var unsavedPaths: Set<String> = []
    private(set) var contents: LibraryContents?
    /// The photos in the order of the screen.
    private(set) var shownPaths: [String] = []

    @ObservationIgnored let changes = Observers<Change>()
    @ObservationIgnored private var items: [String: MediaMetadataSummary] = [:]
    @ObservationIgnored private let daemon: DaemonController
    @ObservationIgnored private let settings: UserDefaults
    @ObservationIgnored private var observations: [@MainActor () -> Void] = []
    @ObservationIgnored private var reading: Task<Void, Never>?
    @ObservationIgnored private var viewing: Task<Void, Never>?
    @ObservationIgnored private var naming: Task<Void, Never>?
    @ObservationIgnored private var everyone: [String] = []
    @ObservationIgnored private var isOutdated = false
    @ObservationIgnored private var isRefreshPlanned = false
    @ObservationIgnored private var isListed = false
    @ObservationIgnored private var isReading = false
    /// The question that the photos on the screen answer.
    @ObservationIgnored private var shownRequest: PhotoViewRequest?
    /// Chosen photos that the list would not show anymore.
    @ObservationIgnored private var kept: Set<String> = []
    /// Photos to choose as soon as they are listed, such as one that just changed its name.
    @ObservationIgnored private(set) var awaited: Set<String> = []

    init(daemon: DaemonController, settings: UserDefaults = .standard) {
        self.daemon = daemon
        self.settings = settings
        sort = settings.string(forKey: "PhotoSort").flatMap(PhotoSort.init) ?? .name
        isDescending = settings.bool(forKey: "PhotoSortIsDescending")
        layout = settings.string(forKey: "PhotoLayout").flatMap(Layout.init) ?? .grid
        let size = settings.double(forKey: "PhotoTileSize")
        tileSize = Self.tileSizes.contains(size) ? size : 150

        let library = daemon.libraryChanges.add { [weak self] in
            self?.follow($0)
            self?.readEveryone()
            self?.refreshImpossibleDates()
        }
        let dismissals = daemon.photoIndex.dismissals.add { [weak self] in self?.refreshImpossibleDates() }
        let batches = daemon.photos.batches.add { [weak self] batch in
            guard let self, batch.ruleID == source?.ruleID else { return }
            if batch.isComplete { isReadingDetails = false }
            // An edit can be faster than this reading, and already told what the photo holds now.
            let missing = batch.items.filter { self.items[$0.filePath]?.metadataLoaded == false }
            if update(missing) { planRefresh() }
        }
        let edits = daemon.photos.edits.add { [weak self] photos in
            guard let self else { return }
            if update(photos) { refresh() }
            readEveryone()
        }
        observations = [library.cancel, batches.cancel, edits.cancel, dismissals.cancel]
        readEveryone()
    }

    func close() {
        observations.forEach { $0() }
        observations = []
        reading?.cancel()
        viewing?.cancel()
        naming?.cancel()
    }

    /// A date can become right without a change in the photo: another birth year, or an answer.
    private func refreshImpossibleDates() {
        if source?.part == .gap(.impossibleDate) { planRefresh() }
    }

    /// Someone who was named in another folder keeps the same name here.
    private func readEveryone() {
        naming?.cancel()
        naming = Task {
            try? await Task.sleep(for: .milliseconds(400))
            guard !Task.isCancelled else { return }
            let names: [String]? = try? await daemon.folders.ask("getKnownPeople", [String: String]())
            if let names, !Task.isCancelled { everyone = names }
        }
    }

    // MARK: - What is shown

    func photo(_ path: String) -> MediaMetadataSummary? { items[path] }

    /// In the order of the screen.
    var selectedPhotos: [MediaMetadataSummary] {
        guard !selection.isEmpty else { return [] }
        return shownPaths.filter(selection.contains).compactMap { items[$0] }
    }

    /// Everyone who is named in the photos of the folder, in the order of the alphabet, then those of the
    /// other folders.
    var people: [String] {
        let names = Set(items.values.flatMap { $0.people + $0.faceRegions.map(\.name) }.filter { !$0.isEmpty })
        return names.sorted { $0.localizedStandardCompare($1) == .orderedAscending } + everyone.filter { !names.contains($0) }
    }

    private var folder: LibraryContents.Folder? { contents?.rules.first { $0.id == source?.ruleID } }
    private var album: LibraryContents.Album? { contents?.albums.first { $0.id == source?.ruleID } }

    /// Every photo of the folder, also those that the search hides.
    var allPaths: [String] { items.keys.sorted { $0.localizedStandardCompare($1) == .orderedAscending } }
    var hasLocalPhotos: Bool { items.values.contains(where: \.isLocalPhoto) }

    var needsPermission: Bool { folder?.needsPermission == true }
    /// The photos at the top of a folder that has subfolders.
    var inboxCount: Int { canMovePhotos ? folder?.rootInboxCount ?? 0 : 0 }
    /// Those that the person leaves there. Nothing asks about them, but they can still go elsewhere.
    var stayingCount: Int { canMovePhotos ? folder?.rootStayingCount ?? 0 : 0 }
    /// Only the photos of a folder that has subfolders can go somewhere else in it.
    var canMovePhotos: Bool { folder?.targetMode == WatchedFolders.TargetMode.subfolders.rawValue }
    /// A smart album chooses its photos itself.
    var canRemoveFromAlbum: Bool { source?.isAlbum == true && album?.search == nil }

    // MARK: - Folder

    func open(_ next: Source) {
        guard next != source else { return }
        if isLarge {
            isLarge = false
            changes.send(.large)
        }
        // The filter helps to go through the folders one after the other.
        let isPart = next.part != nil || source?.part != nil
        let filter = source?.isAlbum == false && !next.isAlbum && !isPart ? search.filter : .all
        // A part of the folder, or the whole folder again: its photos are already known.
        let keepsFiles = isListed && !searchesWholeFolder && next.hasSameFiles(as: source)
        source = next
        if !keepsFiles {
            items = [:]
            isListed = false
        }
        awaited = []
        isLoading = true
        searchesWholeFolder = false
        search = PhotoSearch(filter: filter)
        if let saved = album?.search { search = saved }
        shownRequest = nil
        show(PhotoView())
        changes.send(.options)
        keepsFiles ? refresh() : reload()
    }

    /// Reads the files of the folder again.
    func reload() {
        guard let source else { return }
        reading?.cancel()
        isReading = true
        reading = Task {
            if contents == nil, let snapshot = try? await daemon.folders.snapshot() {
                contents = Self.decode(snapshot)
            }
            // The first time, the album is only known now.
            if !isListed, source == self.source, !search.isActive, let saved = album?.search {
                search = saved
                changes.send(.options)
            }
            let list = await daemon.photos.list(
                ruleID: source.ruleID,
                subfolder: openSubfolder,
                recursive: true,
                fastOnly: true
            )
            // Another part of the same folder can be open since then.
            guard !Task.isCancelled, source.hasSameFiles(as: self.source) else { return }
            items = Dictionary(list.map { ($0.filePath, $0) }) { first, _ in first }
            isReadingDetails = list.contains { !$0.metadataLoaded }
            isListed = true
            isReading = false
            refresh()
        }
    }

    /// The part of the folder that is shown.
    var openSubfolder: String? { searchesWholeFolder ? nil : source?.relativePath }

    private static func decode(_ snapshot: CoreJSON) -> LibraryContents? {
        try? JSONDecoder().decode(LibraryContents.self, from: Data(snapshot.text.utf8))
    }

    /// Reads the photos again when files came, left or changed their name.
    private func follow(_ snapshot: CoreJSON) {
        guard let latest = Self.decode(snapshot), latest != contents else { return }
        contents = latest
        reload()
    }

    /// True when one of the photos is in the folder.
    private func update(_ photos: [MediaMetadataSummary]) -> Bool {
        var isChanged = false
        for var photo in photos {
            guard let known = items[photo.filePath] else { continue }
            if photo.relativeFolder.isEmpty { photo.relativeFolder = known.relativeFolder }
            items[photo.filePath] = photo
            isChanged = true
        }
        if isChanged { changes.send(.details) }
        return isChanged
    }

    // MARK: - Order given by the shared core

    /// The details of a large folder arrive in many small groups.
    private func planRefresh() {
        guard !isRefreshPlanned else { return }
        isRefreshPlanned = true
        Task {
            try? await Task.sleep(for: .milliseconds(400))
            isRefreshPlanned = false
            refresh()
        }
    }

    /// Asks once at a time. What changes in the meantime is asked right after.
    private func refresh() {
        guard isListed else { return }
        isOutdated = true
        guard viewing == nil else { return }
        viewing = Task {
            while isOutdated, !Task.isCancelled, let source, let request = request(for: search) {
                isOutdated = false
                let view: PhotoView? = try? await daemon.folders.ask("viewPhotos", request)
                guard let view, source == self.source, isListed, !Task.isCancelled else { continue }
                isLoading = false
                let isSameQuestion = request == shownRequest
                shownRequest = request
                show(view, keepsChosen: isSameQuestion)
            }
            viewing = nil
        }
    }

    private func request(for search: PhotoSearch) -> PhotoViewRequest? {
        guard let source else { return nil }
        return PhotoViewRequest(
            ruleID: source.ruleID,
            relativeSubfolderPath: openSubfolder,
            search: search,
            sort: sort,
            isDescending: isDescending,
            // The photos of an album come from many folders, and are shown together.
            groupsFolders: layout == .grid && !source.isAlbum,
            slice: source.part?.slice,
            among: source.part?.among,
            onlyUnnumbered: source.part?.isUnnumbered == true
        )
    }

    private func show(_ view: PhotoView, keepsChosen: Bool = false) {
        counts = view.counts
        let before = shownPaths
        var known = present(view.sections)
        kept = []
        if keepsChosen, !isLarge {
            kept = selection.subtracting(known.flatMap(\.filePaths)).filter { items[$0] != nil }
            // A photo that just got its date leaves the photos without a date, but not under the hands of
            // the person: it stays until they choose another one.
            for path in shownPaths where kept.contains(path) { put(path, in: &known) }
        }
        if isLarge {
            // A date that is saved must not take the open photo out of a list of photos without a date.
            let listed = present(sections)
            if Set(known.flatMap(\.filePaths)).isSubset(of: listed.flatMap(\.filePaths)) { known = listed }
        }
        let isSame = known == sections
        if !isSame {
            sections = known
            shownPaths = known.flatMap(\.filePaths)
        }
        changes.send(isSame ? .details : .photos)
        if !awaited.isEmpty {
            // An answer about the photos before their last change cannot tell.
            guard !isReading, !isOutdated else { return }
            select(awaited, reveals: true)
            // Also when none was found: whoever chose them must know.
            changes.send(.selection(reveals: false))
        } else if isLarge, selection.isDisjoint(with: shownPaths), let next = neighbor(in: before) {
            select([next], reveals: true)
        } else if !selection.isEmpty {
            // A photo that left the screen must not be changed by mistake.
            select(selection)
        }
    }

    /// Where it was: after the photo that was before it.
    private func put(_ path: String, in sections: inout [PhotoView.Section]) {
        guard let old = self.sections.firstIndex(where: { $0.filePaths.contains(path) }) else { return }
        let folder = self.sections[old].folder
        let before = Set(self.sections[old].filePaths.prefix { $0 != path })
        if let same = sections.firstIndex(where: { $0.folder == folder }) {
            let last = sections[same].filePaths.lastIndex(where: before.contains)
            sections[same].filePaths.insert(path, at: last.map { $0 + 1 } ?? 0)
        } else {
            let folders = Set(self.sections[..<old].map(\.folder))
            let last = sections.lastIndex { folders.contains($0.folder) }
            var section = self.sections[old]
            section.filePaths = [path]
            sections.insert(section, at: last.map { $0 + 1 } ?? 0)
        }
    }

    /// Without the files that are gone.
    private func present(_ sections: [PhotoView.Section]) -> [PhotoView.Section] {
        sections.compactMap { section in
            var section = section
            section.filePaths.removeAll { items[$0] == nil }
            return section.filePaths.isEmpty ? nil : section
        }
    }

    // MARK: - Selection

    func select(_ paths: Set<String>, reveals: Bool = false) {
        awaited = []
        var shown = paths.isEmpty ? [] : paths.intersection(shownPaths)
        if isLarge, shown.count > 1, let first = shownPaths.first(where: shown.contains) { shown = [first] }
        guard shown != selection else { return }
        selection = shown
        changes.send(.selection(reveals: reveals))
        if isLarge, shown.isEmpty { enlarge(false) }
        if !kept.isSubset(of: shown) { refresh() }
    }

    /// The chosen photos, also the ones that the list does not show yet.
    var chosen: Set<String> { awaited.isEmpty ? selection : awaited }

    func selectAll() { select(Set(shownPaths)) }

    /// Like `select`, for photos that the list may not know yet.
    func selectWhenListed(_ paths: Set<String>) {
        guard !paths.isSubset(of: shownPaths) else { return select(paths, reveals: true) }
        awaited = paths
        reload()
    }

    // MARK: - One photo in large

    var largePhoto: MediaMetadataSummary? { isLarge ? selectedPhotos.first : nil }

    /// A slideshow needs more than one.
    var hasManyPictures: Bool {
        shownPaths.lazy.filter { self.items[$0]?.mediaKind == .photo }.prefix(2).count == 2
    }

    func enlarge(_ isLarge: Bool) {
        guard isLarge != self.isLarge else { return }
        let first = selectedPhotos.first
        guard !isLarge || first != nil else { return }
        self.isLarge = isLarge
        changes.send(.large)
        if isLarge, let first {
            select([first.filePath])
        } else {
            changes.send(.selection(reveals: true))
            // What was saved in the meantime can change the list.
            refresh()
        }
    }

    /// Opens the photo before or after this one.
    func step(_ offset: Int) {
        guard let path = largePhoto?.filePath, let position = shownPaths.firstIndex(of: path),
              shownPaths.indices.contains(position + offset) else { return }
        select([shownPaths[position + offset]], reveals: true)
    }

    /// After the last one, the first one comes back.
    func showNextPicture() {
        guard let path = largePhoto?.filePath, let position = shownPaths.firstIndex(of: path) else { return }
        let others = shownPaths[(position + 1)...] + shownPaths[..<position]
        guard let next = others.first(where: { items[$0]?.mediaKind == .photo }) else { return }
        select([next], reveals: true)
    }

    /// The photo that takes the place of the open one, when that one left.
    private func neighbor(in paths: [String]) -> String? {
        guard let position = paths.firstIndex(where: selection.contains) else { return nil }
        let isHere = { (path: String) in self.items[path] != nil }
        return paths[(position + 1)...].first(where: isHere) ?? paths[..<position].last(where: isHere)
    }

    // MARK: - Options

    func look(for text: String) {
        guard text != search.text else { return }
        search.text = text
        searchChanged()
    }

    func add(_ token: SearchToken) {
        search.text = ""
        if !search.tokens.contains(token) { search.tokens.append(token) }
        searchChanged()
    }

    func remove(_ token: SearchToken) {
        search.tokens.removeAll { $0 == token }
        searchChanged()
    }

    func filter(by filter: PhotoFilter) {
        guard filter != search.filter else { return }
        search.filter = filter
        searchChanged()
    }

    /// The person looks for something else than the open smart album.
    var isOtherSearch: Bool { album?.search.map { $0 != search } ?? false }

    /// Looks again for what the open smart album looks for.
    func restoreSearch() {
        guard let saved = album?.search, saved != search else { return }
        search = saved
        searchChanged()
    }

    func clearSearch() {
        guard search.isActive else { return }
        search = PhotoSearch()
        searchChanged()
    }

    private func searchChanged() {
        changes.send(.options)
        if searchesWholeFolder, !search.hasWords {
            searchesWholeFolder = false
            reload()
        } else {
            refresh()
        }
    }

    func searchWholeFolder(_ isWhole: Bool) {
        guard isWhole != searchesWholeFolder else { return }
        searchesWholeFolder = isWhole
        changes.send(.options)
        reload()
    }

    func sort(by sort: PhotoSort, isDescending: Bool) {
        guard sort != self.sort || isDescending != self.isDescending else { return }
        self.sort = sort
        self.isDescending = isDescending
        settings.set(sort.rawValue, forKey: "PhotoSort")
        settings.set(isDescending, forKey: "PhotoSortIsDescending")
        changes.send(.options)
        refresh()
    }

    func show(as layout: Layout) {
        guard layout != self.layout else { return }
        self.layout = layout
        settings.set(layout.rawValue, forKey: "PhotoLayout")
        changes.send(.options)
        refresh()
    }

    func resizeTiles(to size: Double) {
        let size = min(max(size, Self.tileSizes.lowerBound), Self.tileSizes.upperBound)
        guard size != tileSize else { return }
        tileSize = size
        settings.set(size, forKey: "PhotoTileSize")
        changes.send(.options)
    }

    func markUnsaved(_ paths: Set<String>) {
        guard paths != unsavedPaths else { return }
        unsavedPaths = paths
        changes.send(.details)
    }

    // MARK: - Search

    /// The people, the places and the dates of this folder that look like what is typed.
    func suggestions(for text: String) async -> [SearchSuggestion] {
        var search = search
        search.text = text
        guard let request = request(for: search) else { return [] }
        let view: PhotoView? = try? await daemon.folders.ask("viewPhotos", request)
        return view?.suggestions ?? []
    }

    /// The open smart album looks for this from now on.
    func updateAlbum() async {
        struct Change: Encodable, Sendable {
            let albumID: String
            let search: PhotoSearch
        }
        guard let source, isOtherSearch, search.isActive else { return }
        await daemon.folders.change("changeAlbumSearch", Change(albumID: source.ruleID, search: search))
    }

    func saveSearch(as name: String) async {
        struct SmartAlbum: Encodable, Sendable {
            let name: String
            let search: PhotoSearch
        }
        await daemon.folders.change("createAlbum", SmartAlbum(name: name, search: search))
    }
}
