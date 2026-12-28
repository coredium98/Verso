import AppKit
import WebKit

/// The web view of the interface. It answers the first click on an inactive window, and takes the
/// folders dropped on it before the page sees them.
@MainActor
public final class VersoWebView: WKWebView {
    public var onFolderDragChange: ((Bool) -> Void)?
    public var onFoldersDropped: (([URL]) -> Void)?
    private var isTakingFolders = false

    public override func acceptsFirstMouse(for event: NSEvent?) -> Bool {
        true
    }

    public override func draggingEntered(_ sender: any NSDraggingInfo) -> NSDragOperation {
        isTakingFolders = !Self.folders(in: sender.draggingPasteboard).isEmpty
        guard isTakingFolders else { return super.draggingEntered(sender) }
        onFolderDragChange?(true)
        return .copy
    }

    public override func draggingUpdated(_ sender: any NSDraggingInfo) -> NSDragOperation {
        isTakingFolders ? .copy : super.draggingUpdated(sender)
    }

    public override func draggingExited(_ sender: (any NSDraggingInfo)?) {
        guard isTakingFolders else { return super.draggingExited(sender) }
        endFolderDrag()
    }

    public override func prepareForDragOperation(_ sender: any NSDraggingInfo) -> Bool {
        isTakingFolders || super.prepareForDragOperation(sender)
    }

    public override func performDragOperation(_ sender: any NSDraggingInfo) -> Bool {
        guard isTakingFolders else { return super.performDragOperation(sender) }
        endFolderDrag()
        onFoldersDropped?(Self.folders(in: sender.draggingPasteboard))
        return true
    }

    private func endFolderDrag() {
        isTakingFolders = false
        onFolderDragChange?(false)
    }

    public static func folders(in pasteboard: NSPasteboard) -> [URL] {
        let options: [NSPasteboard.ReadingOptionKey: Any] = [.urlReadingFileURLsOnly: true]
        let urls = pasteboard.readObjects(forClasses: [NSURL.self], options: options) as? [URL]
        return (urls ?? []).filter(\.isFolder)
    }
}

extension URL {
    public var isFolder: Bool {
        (try? resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true
    }
}
