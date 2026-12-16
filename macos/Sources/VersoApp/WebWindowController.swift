import AppKit
import Foundation
import UniformTypeIdentifiers
import WebKit

/// Serves static frontend assets over `verso://app/...` so ES modules load cleanly without `file://` CORS limits or local TCP ports.
final class VersoAssetSchemeHandler: NSObject, WKURLSchemeHandler {
    private let rootDirectory: URL

    init(rootDirectory: URL) {
        self.rootDirectory = rootDirectory.standardizedFileURL
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: any WKURLSchemeTask) {
        guard let requestURL = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }

        var relativePath = requestURL.path
        if relativePath.isEmpty || relativePath == "/" {
            relativePath = "/index.html"
        }
        let trimmed = relativePath.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let candidateURL = rootDirectory.appendingPathComponent(trimmed).standardizedFileURL

        // Prevent directory traversal outside the bundled web root.
        guard candidateURL.path.hasPrefix(rootDirectory.path),
              let data = try? Data(contentsOf: candidateURL) else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }

        let mimeType = Self.mimeType(forExtension: candidateURL.pathExtension)
        let response = URLResponse(
            url: requestURL,
            mimeType: mimeType,
            expectedContentLength: data.count,
            textEncodingName: "utf-8"
        )
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: any WKURLSchemeTask) {}

    private static func mimeType(forExtension ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html"
        case "js", "mjs": return "text/javascript"
        case "css": return "text/css"
        case "json": return "application/json"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "woff2": return "font/woff2"
        default:
            if let utType = UTType(filenameExtension: ext), let mime = utType.preferredMIMEType {
                return mime
            }
            return "application/octet-stream"
        }
    }
}

/// Hosts the React UI inside an on-demand WKWebView and tears down 100% of WebKit/GPU resources when closed.
@MainActor
final class WebWindowController: NSObject, NSWindowDelegate {
    private unowned let daemon: DaemonController
    private var window: NSWindow?
    private var webView: WKWebView?
    private var bridgeRouter: BridgeRouter?
    private var observerToken: UUID?

    init(daemon: DaemonController) {
        self.daemon = daemon
        super.init()
    }

    var isWindowOpen: Bool {
        window != nil
    }

    func showWindow() {
        NSApp.setActivationPolicy(.regular)

        if let existing = window {
            existing.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            return
        }

        let contentController = WKUserContentController()
        let router = BridgeRouter(daemon: daemon)
        contentController.addScriptMessageHandler(router, contentWorld: .page, name: "verso")
        self.bridgeRouter = router

        let config = WKWebViewConfiguration()
        config.userContentController = contentController

        if let webRoot = resolveWebRootDirectory() {
            config.setURLSchemeHandler(VersoAssetSchemeHandler(rootDirectory: webRoot), forURLScheme: "verso")
        }

        let wv = WKWebView(frame: NSRect(x: 0, y: 0, width: 1080, height: 720), configuration: config)
        wv.setValue(false, forKey: "drawsBackground")

        let win = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1080, height: 720),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        win.title = "Verso"
        win.titlebarAppearsTransparent = true
        win.isMovableByWindowBackground = true
        win.backgroundColor = NSColor(srgbRed: 0.051, green: 0.051, blue: 0.051, alpha: 1.0)
        win.minSize = NSSize(width: 860, height: 560)
        win.isReleasedWhenClosed = false
        win.contentView = wv
        win.delegate = self
        win.center()

        self.webView = wv
        self.window = win

        if resolveWebRootDirectory() != nil, let appURL = URL(string: "verso://app/index.html") {
            wv.load(URLRequest(url: appURL))
        } else {
            wv.loadHTMLString(
                """
                <html><body style="background:#0d0d0d;color:#f5e6ed;font-family:monospace;padding:32px;">
                <h2>Verso UI bundle missing</h2>
                <p>Run <code>npm run build</code> or <code>make app</code> first.</p>
                </body></html>
                """,
                baseURL: nil
            )
        }

        observerToken = daemon.addObserver { [weak self] snapshot in
            self?.pushSnapshotToWebView(snapshot)
        }

        win.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func windowWillClose(_ notification: Notification) {
        tearDownWebView()
        // Return to menu-bar-only accessory mode so zero Dock/GPU surface stays allocated while idle.
        NSApp.setActivationPolicy(.accessory)
    }

    private func tearDownWebView() {
        if let token = observerToken {
            daemon.removeObserver(token)
            observerToken = nil
        }

        if let wv = webView {
            wv.stopLoading()
            wv.configuration.userContentController.removeScriptMessageHandler(forName: "verso", contentWorld: .page)
            wv.loadHTMLString("", baseURL: nil)
        }

        window?.contentView = nil
        webView = nil
        bridgeRouter = nil
        window = nil
    }

    private func resolveWebRootDirectory() -> URL? {
        if let bundledWebDir = Bundle.main.resourceURL?.appendingPathComponent("web", isDirectory: true),
           FileManager.default.fileExists(atPath: bundledWebDir.appendingPathComponent("index.html").path) {
            return bundledWebDir
        }

        let cwdWebDir = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
            .appendingPathComponent("web/dist", isDirectory: true)
        if FileManager.default.fileExists(atPath: cwdWebDir.appendingPathComponent("index.html").path) {
            return cwdWebDir
        }

        return nil
    }

    private func pushSnapshotToWebView(_ snapshot: AppSnapshotDTO) {
        guard let wv = webView,
              let jsonData = try? JSONEncoder().encode(snapshot),
              let jsonString = String(data: jsonData, encoding: .utf8) else {
            return
        }

        let script = "window.__VERSO_PUSH_SNAPSHOT__ && window.__VERSO_PUSH_SNAPSHOT__(\(jsonString));"
        wv.evaluateJavaScript(script, completionHandler: nil)
    }
}
