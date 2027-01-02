import Foundation
import Observation

/// What a person can do with a watched folder or an album, in the order of the menus.
enum FolderAction: CaseIterable, Identifiable {
    case scan
    case trimSpaces
    case capitalizeFolders
    case numberExisting
    case numberNew
    case copyPath
    case reveal
    case remove
    case renameAlbum
    case removeAlbum

    var id: Self { self }
    var isForAlbum: Bool { self == .renameAlbum || self == .removeAlbum }
    var isDestructive: Bool { self == .remove || self == .removeAlbum }
}

/// A row of the sidebar: a folder or an album.
struct SidebarFolder: Equatable, Identifiable {
    let id: String
    let ruleID: String
    /// `nil` for a watched folder itself.
    var relativePath: String?
    let name: String
    /// The photos in it and below it. 0 when it is not known.
    var photoCount = 0
    /// New photos get the name of the folder and a number.
    var numbersNewPhotos = false
    /// For an album that looks for its photos itself. `nil` for a folder.
    var isSmart: Bool?
    /// Where the folder is. An album is nowhere.
    var path: String?
    var actions: [FolderAction] = []
    var children: [SidebarFolder] = []
}

enum WindowTab: String, CaseIterable {
    case overview
    case studio
    case organize
}

/// What a person can do with the chosen photos.
enum PhotoAction: String, CaseIterable {
    case open
    case editElsewhere
    case quickLook
    case reveal
    case addToAlbum
    case removeFromAlbum
    case sendToApplePhotos
    case askFamily
    case export
    case print
    case toggleFavorite
    case rename
    case move
    case rotateLeft
    case rotateRight
    case crop
    case tagFaces
    case changePerson
    case restoreColors
    case splitScan
    case trash
}

/// What the button beside a notice does.
struct NoticeAction {
    let title: String
    /// It takes back what the notice says.
    var isUndo = false
    let run: @MainActor () -> Void
}

/// The state of the window, for its screens, its toolbar and the menus.
@MainActor
@Observable
final class WindowModel {
    /// The tab of the folders. An album only has photos.
    private var folderTab = WindowTab.overview
    private(set) var selectedPhotoCount = 0
    private(set) var selectedFormatSamples: [String] = []
    /// What just happened, for a few seconds.
    var notice: String?
    /// The button beside the notice.
    @ObservationIgnored var noticeAction: NoticeAction?
    /// The core listed the folders.
    private(set) var isReady = false
    private(set) var folders: [SidebarFolder] = []
    private(set) var albums: [SidebarFolder] = []
    private(set) var selectedFolderID: String?
    var expandedFolderIDs: Set<String> = []
    /// The photos that the person opened from another screen, in its place.
    private(set) var openPart: FolderPart?
    /// Whose photos are open.
    var openPerson: String? { if case let .person(name) = openPart { name } else { nil } }

    /// The panel beside the photos and the subfolders.
    var showsInspector = true
    var text = AppText(language: "fr")
    var isWatchingPaused = false
    /// A version of Verso that the person can download.
    var newRelease: UpdateCheck.Release?
    /// The album whose name is being written in the sidebar.
    var renamedAlbumID: String?
    /// The window is too narrow for the panel, until the person asks for it.
    var isTooNarrow = false
    var analysis: AIIndexProgressEventDTO?

    /// Where the person comes back from an album.
    @ObservationIgnored private var lastFolderID: String?

    /// The watched folder that holds the selection.
    var selectedRule: SidebarFolder? {
        guard let selectedFolderID else { return nil }
        return folders.first { $0.id == selectedFolderID || selectedFolderID.hasPrefix($0.id + "/") }
    }

    private var selectedAlbum: SidebarFolder? {
        albums.first { $0.id == selectedFolderID }
    }

    /// What the actions of the toolbar and of the menu bar apply to.
    var openItem: SidebarFolder? { selectedAlbum ?? selectedRule }

    var activeTab: WindowTab { selectedAlbum == nil ? folderTab : .studio }

    /// Nothing was added yet: the window only welcomes the person.
    var isEmpty: Bool { isReady && folders.isEmpty && albums.isEmpty }

    var title: String { openItem?.name ?? "" }

    /// How many photos it holds.
    var subtitle: String {
        guard let id = selectedFolderID, let item = Self.find(id, in: folders + albums) else { return "" }
        let kind = item.isSmart.map { $0 ? text.smartAlbum : text.album }
        let count = item.photoCount > 0 ? text.photoCount(item.photoCount) : nil
        return [item.relativePath, kind, count].compactMap { $0 }.joined(separator: " · ")
    }

    /// What is between the sidebar and the inspector.
    enum Screen {
        case photos
        case overview
        case organize
        case noFolder
    }

    var screen: Screen {
        if selectedAlbum != nil { return .photos }
        guard selectedRule != nil else { return .noFolder }
        return switch activeTab {
        case .studio: .photos
        case .overview: openPart == nil ? .overview : .photos
        case .organize: openPart == nil ? .organize : .photos
        }
    }

    var showsPhotos: Bool { screen == .photos }

    var hasInspector: Bool { screen == .photos || screen == .organize }
    var isInspectorVisible: Bool { hasInspector && showsInspector && !isTooNarrow }

    /// The subfolder that is chosen in the sidebar.
    var openSubfolder: String? { selectedFolderID.flatMap { Self.find($0, in: folders)?.relativePath } }

    /// The photos of the screen. The other screens describe them, so they are ready when one opens some.
    var photoSource: PhotoBrowser.Source? {
        guard screen != .noFolder, let open = openItem, let id = selectedFolderID else { return nil }
        let subfolder = Self.find(id, in: folders + albums)?.relativePath
        return .init(
            ruleID: open.ruleID, relativePath: openPart?.subfolder ?? subfolder, name: open.name, isAlbum: selectedAlbum != nil, part: openPart
        )
    }

    /// Shows a part of the folder in the place of the screen that describes it, or that screen again.
    func open(_ part: FolderPart?) {
        guard activeTab != .studio, selectedAlbum == nil else { return }
        openPart = part
    }

    func show(_ library: WatchedLibrary) {
        let (folders, albums) = (library.folderRows(), library.albumRows)
        if folders != self.folders { self.folders = folders }
        if albums != self.albums { self.albums = albums }
        isReady = true
        // What was open can be gone: the watched folder around it stays, or the first one.
        if selectedFolderID.flatMap({ Self.find($0, in: folders + albums) }) == nil {
            choose(selectedRule?.id ?? lastFolderID.flatMap { Self.find($0, in: folders)?.id } ?? folders.first?.id)
        }
    }

    /// Opens a tab of the folder. From an album, it goes back to the last folder.
    func choose(_ tab: WindowTab) {
        guard tab != activeTab else { return }
        if selectedAlbum != nil { choose(lastFolderID ?? folders.first?.id) }
        folderTab = tab
        openPart = nil
    }

    /// `samples` holds one photo of each file format.
    func choosePhotos(_ count: Int, _ samples: [String]) {
        selectedPhotoCount = count
        selectedFormatSamples = samples
    }

    /// Whether this many photos allow it.
    func canRun(_ action: PhotoAction) -> Bool {
        let forOne: [PhotoAction] = [.rename, .crop, .tagFaces, .restoreColors, .splitScan]
        return forOne.contains(action) ? selectedPhotoCount == 1 : selectedPhotoCount > 0
    }

    func has(_ id: String) -> Bool { Self.find(id, in: folders + albums) != nil }

    /// Opens a folder or an album. False when it is already open, or not there anymore.
    @discardableResult
    func choose(_ id: String?) -> Bool {
        guard id != selectedFolderID else { return false }
        guard let id else {
            selectedFolderID = nil
            return true
        }
        guard has(id) else { return false }
        selectedFolderID = id
        openPart = nil
        reveal(id)
        return true
    }

    /// Opens the folders above the selection, once: the person can close them again.
    private func reveal(_ id: String) {
        guard let rule = selectedRule else { return }
        lastFolderID = id
        var parent = rule.id
        expandedFolderIDs.insert(parent)
        for name in id.dropFirst(rule.id.count).split(separator: "/").dropLast() {
            parent += "/\(name)"
            expandedFolderIDs.insert(parent)
        }
    }

    private static func find(_ id: String, in folders: [SidebarFolder]) -> SidebarFolder? {
        for folder in folders {
            if folder.id == id { return folder }
            if id.hasPrefix(folder.id + "/"), let found = find(id, in: folder.children) { return found }
        }
        return nil
    }
}
