import AppKit
import VersoSystem
import WebKit

/// Shows the dialogs of the interface as real sheets.
///
/// The interface opens an empty page with `window.open` and draws a dialog in it. That page lives in
/// a sheet, which appears when the page first reports its size and then follows it.
/// The other half is `utils/nativeSheet.ts`.
@MainActor
final class WebSheets: NSObject, WKUIDelegate, WKScriptMessageHandlerWithReply {
    static let handlerName = "sheet"

    private struct Sheet {
        let window: NSWindow
        let page: WKWebView
        weak var parent: NSWindow?
    }

    private var sheets: [Sheet] = []

    func closeAll() {
        for sheet in sheets.reversed() {
            end(sheet)
        }
        sheets.removeAll()
    }

    // MARK: - WKUIDelegate

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        let url = navigationAction.request.url
        if let url, ["https", "http"].contains(url.scheme) {
            // A link of the interface, such as the page of a new version.
            NSWorkspace.shared.open(url)
            return nil
        }
        let address = url?.absoluteString ?? ""
        guard address.isEmpty || address == "about:blank", let opener = webView.window else { return nil }

        let page = VersoWebView(frame: opener.contentLayoutRect, configuration: configuration)
        page.uiDelegate = self
        let window = NSWindow(contentRect: page.frame, styleMask: [.titled], backing: .buffered, defer: true)
        window.isReleasedWhenClosed = false
        window.contentView = page
        // Quitting stays possible while a dialog is open.
        window.preventsApplicationTerminationWhenModal = false
        sheets.append(Sheet(window: window, page: page, parent: opener))
        return page
    }

    func webViewDidClose(_ webView: WKWebView) {
        guard let index = sheets.firstIndex(where: { $0.page === webView }) else { return }
        end(sheets.remove(at: index))
    }

    private func end(_ sheet: Sheet) {
        if let parent = sheet.window.sheetParent {
            parent.endSheet(sheet.window)
        }
        sheet.window.contentView = nil
    }

    // MARK: - Size reported by the page

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) async -> (Any?, String?) {
        guard let sheet = sheets.first(where: { $0.page === message.webView }),
              let size = message.body as? [String: Double],
              let width = size["width"], let height = size["height"] else {
            return (nil, "Unknown sheet")
        }
        resize(sheet, to: NSSize(width: width, height: height))
        return (true, nil)
    }

    private func resize(_ sheet: Sheet, to size: NSSize) {
        let window = sheet.window
        guard window.sheetParent == nil else {
            // The top edge stays in place, attached to the title bar.
            var frame = window.frameRect(forContentRect: NSRect(origin: .zero, size: size))
            frame.origin = NSPoint(x: window.frame.midX - frame.width / 2, y: window.frame.maxY - frame.height)
            window.setFrame(frame, display: true)
            return
        }
        guard let parent = sheet.parent else { return }
        window.title = sheet.page.title ?? ""
        window.setContentSize(size)
        parent.frontmostSheet.beginSheet(window)
        window.makeFirstResponder(sheet.page)
    }
}

extension NSUserInterfaceItemIdentifier {
    /// The window of the interface.
    static let main = NSUserInterfaceItemIdentifier("main")
    static let settings = NSUserInterfaceItemIdentifier("settings")
}

extension NSWindow {
    var isVersoWindow: Bool { identifier == .main || identifier == .settings }

    /// The window that can receive a new sheet: a sheet that is already open, or the window itself.
    var frontmostSheet: NSWindow {
        attachedSheet?.frontmostSheet ?? self
    }
}

extension NSOpenPanel {
    /// Chooses folders instead of files.
    static func forFolders(prompt: String) -> NSOpenPanel {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false
        panel.prompt = prompt
        return panel
    }
}

extension NSSavePanel {
    /// Asks the person, in a sheet of the window they are using. Answers `false` when they cancel.
    func ask() async -> Bool {
        NSApp.activate(ignoringOtherApps: true)
        let windows = NSApp.windows.filter { $0.isVersoWindow && $0.isVisible && !$0.isMiniaturized }
        let window = windows.first(where: \.isKeyWindow) ?? windows.first { $0.identifier == .main }
        guard let window else {
            return await begin() == .OK
        }
        return await beginSheetModal(for: window.frontmostSheet) == .OK
    }
}
