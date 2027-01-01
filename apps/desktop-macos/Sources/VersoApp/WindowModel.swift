import Foundation
import Observation

/// What a person can do with a watched folder or an album, in the order of the menus.
enum FolderAction: CaseIterable, Identifiable {
    case scan
    case trimSpaces
    case capitalizeFolders
    case numberExisting
    case copyPath
    case reveal
    case togglePause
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
    var detail = ""
    var isPaused = false
    /// For an album that looks for its photos itself. `nil` for a folder.
    var isSmart: Bool?
    /// Where the folder is. An album is nowhere.
    var path: String?
    /// The name that the next photo of this folder gets.
    var nextName: String?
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
    case restoreColors
    case splitScan
    case trash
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
    /// The core listed the folders.
    private(set) var isReady = false
    private(set) var folders: [SidebarFolder] = []
    private(set) var albums: [SidebarFolder] = []
    private(set) var selectedFolderID: String?
    var expandedFolderIDs: Set<String> = []
    /// The photos that the person opened from another screen, in its place.
    private(set) var openPart: FolderPart?

    /// The panel beside the photos and the subfolders.
    var showsInspector = true
    var text = AppText(language: "fr")
    var isWatchingPaused = false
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

    var title: String { openItem?.name ?? "" }

    /// The end of the path, and the name of the next photo of a folder that holds its photos itself.
    var subtitle: String {
        if let selectedAlbum { return selectedAlbum.isSmart == true ? text.smartAlbum : text.album }
        guard let rule = selectedRule, let id = selectedFolderID else { return "" }
        let path = Self.find(id, in: folders)?.path ?? rule.path ?? ""
        let end = path.split(separator: "/").suffix(4).joined(separator: " / ")
        return rule.nextName.map { "\(end) · \(text.nextName) : \($0)" } ?? end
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
    var isInspectorVisible: Bool { hasInspector && showsInspector }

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
        let (folders, albums) = (library.folderRows(text), library.albumRows)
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
