import Foundation
import Observation

/// Something a person can do with a watched folder or an album. The interface decides the list and runs it.
struct FolderAction: Decodable, Equatable, Identifiable {
    let id: String
    let title: String
    let isDestructive: Bool?
}

/// A row of the sidebar: a folder or an album.
struct SidebarFolder: Decodable, Equatable, Identifiable {
    let id: String
    let ruleID: String
    /// `nil` for a watched folder itself.
    let relativePath: String?
    let name: String
    let detail: String
    let isPaused: Bool
    /// For an album that looks for its photos itself.
    let isSmart: Bool?
    let actions: [FolderAction]
    let children: [SidebarFolder]
}

enum WindowTab: String, CaseIterable, Decodable {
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

/// What the interface wants its window to show. A field that is left out keeps its value.
struct WindowUpdate: Decodable {
    var title: String?
    var subtitle: String?
    var activeTab: WindowTab?
    var isEditingText: Bool?
    var selectedFolderID: String?
    var selectionRequest: Int?
    var folders: [SidebarFolder]?
    var albums: [SidebarFolder]?
    /// The web interface starts or stops describing the photos chosen in the native screen.
    var followsPhotos: Bool?
    /// Photos that the web interface chose, such as the one after a saved date.
    var selectedPhotos: [String]?
    /// What just happened.
    var notice: String?
    /// What went wrong.
    var error: String?
}

/// The state of the window, for the toolbar, the sidebar and the menus. The web interface still owns the
/// part that it publishes.
@MainActor
@Observable
final class WindowModel {
    private(set) var title = ""
    private(set) var subtitle = ""
    private(set) var activeTab = WindowTab.overview
    private(set) var isEditingText = false
    private(set) var selectedPhotoCount = 0
    private(set) var selectedFormatSamples: [String] = []
    /// What just happened, for a few seconds.
    var notice: String?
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

    @ObservationIgnored private var lastRequest = 0
    /// The folders above the selection are still to open: the list can arrive after the selection.
    @ObservationIgnored private var mustReveal = false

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

    /// What is between the sidebar and the inspector.
    enum Screen {
        case photos
        case overview
        case organize
        /// Without a folder, the web interface still asks for one.
        case page
    }

    var screen: Screen {
        if selectedAlbum != nil { return .photos }
        guard selectedRule != nil else { return .page }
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
        guard screen != .page, let open = openItem, let id = selectedFolderID else { return nil }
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

    func apply(_ update: WindowUpdate) {
        if let title = update.title { self.title = title }
        if let subtitle = update.subtitle { self.subtitle = subtitle }
        if let activeTab = update.activeTab, activeTab != self.activeTab {
            self.activeTab = activeTab
            openPart = nil
        }
        if let isEditingText = update.isEditingText { self.isEditingText = isEditingText }
        if let folders = update.folders, folders != self.folders { self.folders = folders }
        if let albums = update.albums, albums != self.albums { self.albums = albums }
        // An answer to an earlier choice must not undo a newer one, for example with the arrow keys.
        if let id = update.selectedFolderID, (update.selectionRequest ?? 0) >= lastRequest {
            select(id.isEmpty ? nil : id)
        }
        revealSelection()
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

    /// Shows a choice of the person right away. Returns what the interface must open.
    func choose(_ id: String) -> (folder: SidebarFolder, request: Int)? {
        guard id != selectedFolderID, let folder = Self.find(id, in: folders + albums) else { return nil }
        lastRequest += 1
        select(id)
        revealSelection()
        return (folder, lastRequest)
    }

    private func select(_ id: String?) {
        guard id != selectedFolderID else { return }
        selectedFolderID = id
        openPart = nil
        mustReveal = true
    }

    /// Opens the folders above the selection, once: the person can close them again.
    private func revealSelection() {
        guard mustReveal, let id = selectedFolderID, let rule = selectedRule else { return }
        mustReveal = false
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
