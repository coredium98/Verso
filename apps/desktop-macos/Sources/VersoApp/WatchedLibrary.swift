import Foundation
import VersoMetadata
import VersoSystem

/// The watched folders and the albums, for the sidebar and for what a person does with them.
struct WatchedLibrary: Decodable, Equatable, Sendable {
    struct Node: Decodable, Equatable, Sendable {
        let name: String
        let relativePath: String
        let mediaFileCount: Int
        let children: [Node]
    }

    struct Subfolder: Decodable, Equatable, Sendable {
        let relativePath: String
    }

    struct Folder: Decodable, Equatable, Identifiable, Sendable {
        let id: String
        let folderPath: String
        let folderName: String
        let isEnabled: Bool
        let targetMode: WatchedFolders.TargetMode
        /// The name of the next photo of a folder that holds its photos itself.
        let directNextSequencePreview: String
        /// The photos at the top of the folder that wait for a subfolder.
        let rootInboxCount: Int
        let discoveredSubfolders: [Subfolder]
        let folderTree: [Node]
    }

    struct Album: Decodable, Equatable, Identifiable, Sendable {
        let id: String
        let name: String
        /// Not known for an album that looks for its photos itself.
        let photoCount: Int?
        let search: PhotoSearch?

        var isSmart: Bool { search != nil }
    }

    let rules: [Folder]
    let albums: [Album]
    /// What went wrong in the last action.
    let lastError: String?
    let recentActivity: [LibraryContents.Rename]
    let undoableCount: Int

    /// Nothing when the answer is not about the whole library.
    static func read(_ answer: CoreJSON) -> WatchedLibrary? {
        try? JSONDecoder().decode(WatchedLibrary.self, from: Data(answer.text.utf8))
    }

    func folder(_ id: String?) -> Folder? { rules.first { $0.id == id } }

    /// How many files the last action renamed or moved, when it came after `before`.
    func renamedCount(since before: WatchedLibrary?) -> Int {
        recentActivity.first?.id == before?.recentActivity.first?.id ? 0 : undoableCount
    }

    // MARK: - Sidebar

    func folderRows(_ text: AppText) -> [SidebarFolder] {
        rules.map { rule in
            let holdsPhotos = rule.targetMode == .directFolder
            return SidebarFolder(
                id: rule.id, ruleID: rule.id, name: rule.folderName,
                detail: !rule.isEnabled ? text.folderPaused
                    : holdsPhotos ? rule.directNextSequencePreview : String(rule.discoveredSubfolders.count),
                isPaused: !rule.isEnabled, path: rule.folderPath,
                nextName: holdsPhotos ? rule.directNextSequencePreview : nil,
                actions: FolderAction.allCases.filter { action in
                    !action.isForAlbum && !(holdsPhotos && action == .capitalizeFolders)
                },
                children: rule.folderTree.map { Self.row($0, in: rule) }
            )
        }
    }

    private static func row(_ node: Node, in rule: Folder) -> SidebarFolder {
        SidebarFolder(
            id: "\(rule.id)/\(node.relativePath)", ruleID: rule.id, relativePath: node.relativePath, name: node.name,
            detail: node.mediaFileCount > 0 ? String(node.mediaFileCount) : "",
            path: "\(rule.folderPath)/\(node.relativePath)", children: node.children.map { row($0, in: rule) }
        )
    }

    var albumRows: [SidebarFolder] {
        albums.map { album in
            SidebarFolder(
                id: album.id, ruleID: album.id, name: album.name, detail: album.photoCount.map(String.init) ?? "",
                isSmart: album.isSmart, actions: FolderAction.allCases.filter(\.isForAlbum)
            )
        }
    }
}
