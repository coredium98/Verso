import AppKit
import Quartz

/// Shows photos in Quick Look, like the Finder.
@MainActor
final class QuickLookController: NSObject, @preconcurrency QLPreviewPanelDataSource,
    @preconcurrency QLPreviewPanelDelegate {
    static let shared = QuickLookController()

    private var urls: [URL] = []
    private weak var keys: NSView?
    private var frame: (String) -> NSRect? = { _ in nil }

    private var panel: QLPreviewPanel? {
        guard QLPreviewPanel.sharedPreviewPanelExists(), let panel = QLPreviewPanel.shared(),
              panel.isVisible else { return nil }
        return panel
    }

    /// Shows `path` in large. The arrows go to the other `paths`, in the same place: what is different
    /// then stands out.
    func compare(_ paths: [String], from path: String) {
        let paths = paths.filter(FileManager.default.fileExists(atPath:))
        if panel != nil { urls = [] }
        toggle(paths)
        if let start = paths.firstIndex(of: path) { panel?.currentPreviewItemIndex = start }
    }

    /// Closes the panel when it already shows these photos. `keys` receives the arrows, so that they go
    /// from photo to photo, and `frame` says where a photo is on the screen.
    func toggle(_ paths: [String], keys: NSView? = nil, frame: @escaping (String) -> NSRect? = { _ in nil }) {
        let next = paths.filter(FileManager.default.fileExists(atPath:)).map { URL(fileURLWithPath: $0) }
        guard !next.isEmpty else { return NSSound.beep() }
        self.keys = keys
        self.frame = frame
        if let panel, urls == next { return panel.orderOut(nil) }
        urls = next
        guard let panel = QLPreviewPanel.shared() else { return }
        panel.dataSource = self
        panel.delegate = self
        panel.reloadData()
        panel.makeKeyAndOrderFront(nil)
    }

    /// Shows what is chosen now, while the panel is open.
    func follow(_ paths: [String]) {
        guard keys != nil, let panel, !paths.isEmpty else { return }
        urls = paths.map { URL(fileURLWithPath: $0) }
        panel.reloadData()
    }

    func numberOfPreviewItems(in panel: QLPreviewPanel!) -> Int { urls.count }

    func previewPanel(_ panel: QLPreviewPanel!, previewItemAt index: Int) -> (any QLPreviewItem)! {
        urls.indices.contains(index) ? urls[index] as NSURL : nil
    }

    func previewPanel(_ panel: QLPreviewPanel!, handle event: NSEvent!) -> Bool {
        guard event.type == .keyDown, let keys, urls.count == 1,
              event.specialKey.map([.upArrow, .downArrow, .leftArrow, .rightArrow].contains) == true
        else { return false }
        keys.keyDown(with: event)
        return true
    }

    func previewPanel(_ panel: QLPreviewPanel!, sourceFrameOnScreenFor item: (any QLPreviewItem)!) -> NSRect {
        item.previewItemURL.flatMap { frame($0.path) } ?? .zero
    }
}
