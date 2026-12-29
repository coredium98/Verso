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

/// What the Photo menu does with the photos chosen in the interface.
enum PhotoAction: String, CaseIterable {
    case open
    case addToAlbum
    case askFamily
    case toggleFavorite
    case rename
    case move
    case rotateLeft
    case rotateRight
    case crop
    case trash
}

/// What the interface wants its window to show. A field that is left out keeps its value.
struct WindowUpdate: Decodable {
    var title: String?
    var subtitle: String?
    var activeTab: WindowTab?
    var isInspectorVisible: Bool?
    var isEditingText: Bool?
    var selectedPhotoCount: Int?
    /// One chosen photo of each file format.
    var selectedFormatSamples: [String]?
    var selectedFolderID: String?
    var selectionRequest: Int?
    var folders: [SidebarFolder]?
    var albums: [SidebarFolder]?
}

/// The state of the window. The interface owns it: the toolbar, the sidebar and the menus only show it
/// and send back what a person chose.
@MainActor
@Observable
final class WindowModel {
    private(set) var title = ""
    private(set) var subtitle = ""
    private(set) var activeTab = WindowTab.overview
    private(set) var isInspectorVisible = true
    private(set) var isEditingText = false
    private(set) var selectedPhotoCount = 0
    private(set) var selectedFormatSamples: [String] = []
    private(set) var folders: [SidebarFolder] = []
    private(set) var albums: [SidebarFolder] = []
    private(set) var selectedFolderID: String?
    var expandedFolderIDs: Set<String> = []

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

    func apply(_ update: WindowUpdate) {
        if let title = update.title { self.title = title }
        if let subtitle = update.subtitle { self.subtitle = subtitle }
        if let activeTab = update.activeTab { self.activeTab = activeTab }
        if let isVisible = update.isInspectorVisible { isInspectorVisible = isVisible }
        if let isEditingText = update.isEditingText { self.isEditingText = isEditingText }
        if let count = update.selectedPhotoCount { selectedPhotoCount = count }
        if let samples = update.selectedFormatSamples { selectedFormatSamples = samples }
        if let folders = update.folders, folders != self.folders { self.folders = folders }
        if let albums = update.albums, albums != self.albums { self.albums = albums }
        // An answer to an earlier choice must not undo a newer one, for example with the arrow keys.
        if let id = update.selectedFolderID, (update.selectionRequest ?? 0) >= lastRequest {
            select(id.isEmpty ? nil : id)
        }
        revealSelection()
    }

    /// Whether the chosen photos allow this. Command-Delete belongs to the text while a person types.
    func canRun(_ action: PhotoAction) -> Bool {
        guard !isEditingText else { return false }
        return [.rename, .crop].contains(action) ? selectedPhotoCount == 1 : selectedPhotoCount > 0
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
