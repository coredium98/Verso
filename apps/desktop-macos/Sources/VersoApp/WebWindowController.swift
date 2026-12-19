import AppKit
import Foundation
import UniformTypeIdentifiers
import VersoMetadata
import VersoSystem
import WebKit

/// Serves static frontend assets over `verso://app/...` and bounded, disk-cached thumbnails over `verso://thumb?...`.
@MainActor
final class VersoAssetSchemeHandler: NSObject, WKURLSchemeHandler {
    private let rootDirectory: URL
    private var activeTasks: [ObjectIdentifier: any WKURLSchemeTask] = [:]
    private var runningJobs: [ObjectIdentifier: Task<Void, Never>] = [:]

    init(rootDirectory: URL) {
        self.rootDirectory = rootDirectory.standardizedFileURL
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: any WKURLSchemeTask) {
        guard let requestURL = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }

        // Fast native thumbnail endpoint: `verso://thumb?path=<encoded>&size=320&mtime=1700000&crop=x,y,w,h`
        if requestURL.host == "thumb" {
            let comps = URLComponents(url: requestURL, resolvingAgainstBaseURL: false)
            let requestedSize = comps?.queryItems?.first(where: { $0.name == "size" })?.value.flatMap(Int.init) ?? 320
            let mtimeHint = comps?.queryItems?.first(where: { $0.name == "mtime" })?.value.flatMap(Int64.init) ?? 0
            let cropParam = comps?.queryItems?.first(where: { $0.name == "crop" })?.value
            guard let filePath = comps?.queryItems?.first(where: { $0.name == "path" })?.value,
                  !filePath.isEmpty else {
                urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
                return
            }

            // Synchronous L1 RAM hit (0 async hop)
            if let cached = ThumbnailService.shared.cachedInMemory(
                filePath: filePath,
                mtimeHint: mtimeHint,
                requestedSize: requestedSize,
                cropParam: cropParam
            ) {
                Self.finishJPEG(task: urlSchemeTask, requestURL: requestURL, data: cached, immutable: mtimeHint > 0)
                return
            }

            let taskID = ObjectIdentifier(urlSchemeTask as AnyObject)
            activeTasks[taskID] = urlSchemeTask

            let job = Task.detached(priority: .utility) {
                let thumbData = await ThumbnailService.shared.thumbnailJPEG(
                    forFilePath: filePath,
                    mtimeHint: mtimeHint,
                    requestedSize: requestedSize,
                    cropParam: cropParam
                )
                await MainActor.run { [weak self] in
                    guard let self else { return }
                    self.runningJobs.removeValue(forKey: taskID)
                    guard let task = self.activeTasks.removeValue(forKey: taskID) else {
                        return
                    }
                    guard let thumbData else {
                        task.didFailWithError(URLError(.fileDoesNotExist))
                        return
                    }
                    Self.finishJPEG(task: task, requestURL: requestURL, data: thumbData, immutable: mtimeHint > 0)
                }
            }
            runningJobs[taskID] = job
            return
        }

        var relativePath = requestURL.path
        if relativePath.isEmpty || relativePath == "/" {
            relativePath = "/index.html"
        }
        let trimmed = relativePath.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let candidateURL = rootDirectory.appendingPathComponent(trimmed).standardizedFileURL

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

    func webView(_ webView: WKWebView, stop urlSchemeTask: any WKURLSchemeTask) {
        let taskID = ObjectIdentifier(urlSchemeTask as AnyObject)
        activeTasks.removeValue(forKey: taskID)
        runningJobs.removeValue(forKey: taskID)?.cancel()
    }

    private static func finishJPEG(
        task: any WKURLSchemeTask,
        requestURL: URL,
        data: Data,
        immutable: Bool
    ) {
        let headers: [String: String] = immutable
            ? [
                "Content-Type": "image/jpeg",
                "Content-Length": "\(data.count)",
                "Cache-Control": "public, max-age=31536000, immutable",
            ]
            : [
                "Content-Type": "image/jpeg",
                "Content-Length": "\(data.count)",
            ]
        if let httpResponse = HTTPURLResponse(
            url: requestURL,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) {
            task.didReceive(httpResponse)
        } else {
            task.didReceive(URLResponse(url: requestURL, mimeType: "image/jpeg", expectedContentLength: data.count, textEncodingName: nil))
        }
        task.didReceive(data)
        task.didFinish()
    }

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

/// Host view wrapping WKWebView to intercept native Finder folder drag-and-drop cleanly across the window.
@MainActor
final class FolderDropContainerView: NSView {
    var onDragHoverChanged: ((Bool) -> Void)?
    var onFoldersDropped: (([URL]) -> Void)?

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        registerForDraggedTypes([.fileURL])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func draggingEntered(_ sender: any NSDraggingInfo) -> NSDragOperation {
        let dirs = Self.extractDirectories(from: sender.draggingPasteboard)
        guard !dirs.isEmpty else { return [] }
        onDragHoverChanged?(true)
        return .copy
    }

    override func draggingExited(_ sender: (any NSDraggingInfo)?) {
        onDragHoverChanged?(false)
    }

    override func draggingEnded(_ sender: any NSDraggingInfo) {
        onDragHoverChanged?(false)
    }

    override func performDragOperation(_ sender: any NSDraggingInfo) -> Bool {
        onDragHoverChanged?(false)
        let dirs = Self.extractDirectories(from: sender.draggingPasteboard)
        guard !dirs.isEmpty else { return false }
        onFoldersDropped?(dirs)
        return true
    }

    private static func extractDirectories(from pasteboard: NSPasteboard) -> [URL] {
        guard let urls = pasteboard.readObjects(
            forClasses: [NSURL.self],
            options: [.urlReadingFileURLsOnly: true]
        ) as? [URL] else {
            return []
        }

        var isDir: ObjCBool = false
        return urls.filter { url in
            FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir) && isDir.boolValue
        }
    }
}

/// Hosts the React UI inside an on-demand WKWebView and tears down 100% of WebKit/GPU resources when closed.
@MainActor
final class WebWindowController: NSObject, NSWindowDelegate {
    private static let frameAutosaveName = "VersoMainWindowFrame"

    private unowned let daemon: DaemonController
    private var window: NSWindow?
    private var webView: VersoWebView?
    private var bridgeRouter: BridgeRouter?
    private var observerToken: UUID?
    private var mediaBatchToken: UUID?
    private var isFrontendReady = false
    private var pendingMenuActions: [NativeMenuActionEventDTO] = []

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
        let router = BridgeRouter(daemon: daemon, windowController: self)
        contentController.addScriptMessageHandler(router, contentWorld: .page, name: "verso")
        self.bridgeRouter = router

        let config = WKWebViewConfiguration()
        config.userContentController = contentController

        if let webRoot = resolveWebRootDirectory() {
            config.setURLSchemeHandler(VersoAssetSchemeHandler(rootDirectory: webRoot), forURLScheme: "verso")
        }

        let initialRect = NSRect(x: 0, y: 0, width: 1160, height: 760)
        let wv = VersoWebView(frame: initialRect, configuration: config)
        wv.autoresizingMask = [.width, .height]
        wv.setValue(false, forKey: "drawsBackground")

        let dropContainer = FolderDropContainerView(frame: initialRect)
        dropContainer.autoresizingMask = [.width, .height]
        dropContainer.addSubview(wv)

        dropContainer.onDragHoverChanged = { [weak self] hovering in
            self?.callBridgeBoolean(functionName: "__VERSO_DRAG_HOVER__", value: hovering)
        }
        dropContainer.onFoldersDropped = { [weak self] urls in
            Task { @MainActor [weak self] in
                guard let self else { return }
                if let addedID = await self.daemon.addFolderURLs(urls, defaultMode: .subfolders) {
                    self.sendMenuAction("selectRule", addedRuleID: addedID.uuidString)
                }
            }
        }

        let win = NSWindow(
            contentRect: initialRect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        // Per Apple HIG Toolbars/Windows: title reflects active context while hiding duplicate native title text.
        win.title = daemon.rules.first?.folderName ?? ""
        WindowSurfaceBehavior.configureManagedWindow(
            win,
            minSize: NSSize(width: 860, height: 580)
        )
        win.backgroundColor = NSColor(srgbRed: 0.051, green: 0.051, blue: 0.051, alpha: 1.0)
        win.isReleasedWhenClosed = false
        win.contentView = dropContainer
        win.delegate = self

        let restoredFrame = win.setFrameUsingName(Self.frameAutosaveName)
        if !restoredFrame {
            win.center()
        }
        win.setFrameAutosaveName(Self.frameAutosaveName)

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
        mediaBatchToken = daemon.addMediaBatchObserver { [weak self] batch in
            self?.callBridgeJSON(functionName: "__VERSO_PUSH_MEDIA_BATCH__", payload: batch)
        }

        win.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func updateWindowTitle(_ title: String) {
        window?.title = title
    }

    func beginWindowDrag() {
        guard let win = window else { return }
        WindowSurfaceBehavior.performWindowDrag(
            on: win,
            capturedEvent: webView?.lastLeftMouseDownEvent
        )
    }

    func zoomOrMinimizeWindowFromTitlebar() {
        guard let win = window else { return }
        WindowSurfaceBehavior.performTitlebarDoubleClick(on: win)
    }

    func markFrontendReady() {
        isFrontendReady = true
        if let win = window {
            callBridgeBoolean(
                functionName: "__VERSO_FULLSCREEN__",
                value: win.styleMask.contains(.fullScreen)
            )
        }
        guard !pendingMenuActions.isEmpty else { return }
        let queued = pendingMenuActions
        pendingMenuActions.removeAll()
        for event in queued {
            dispatchMenuActionToWebView(event)
        }
    }

    func sendMenuAction(_ action: String, addedRuleID: String? = nil) {
        let event = NativeMenuActionEventDTO(action: action, addedRuleID: addedRuleID)
        if window == nil {
            pendingMenuActions.append(event)
            showWindow()
            return
        }
        if !isFrontendReady {
            pendingMenuActions.append(event)
            return
        }
        dispatchMenuActionToWebView(event)
    }

    func windowDidBecomeKey(_ notification: Notification) {
        callBridgeBoolean(functionName: "__VERSO_WINDOW_ACTIVE__", value: true)
    }

    func windowDidResignKey(_ notification: Notification) {
        callBridgeBoolean(functionName: "__VERSO_WINDOW_ACTIVE__", value: false)
    }

    func windowDidEnterFullScreen(_ notification: Notification) {
        callBridgeBoolean(functionName: "__VERSO_FULLSCREEN__", value: true)
    }

    func windowDidExitFullScreen(_ notification: Notification) {
        callBridgeBoolean(functionName: "__VERSO_FULLSCREEN__", value: false)
    }

    func windowWillClose(_ notification: Notification) {
        window?.saveFrame(usingName: Self.frameAutosaveName)
        tearDownWebView()
        if daemon.showMenuBarExtra {
            // Return to menu-bar-only accessory mode so zero Dock/GPU surface stays allocated while idle.
            NSApp.setActivationPolicy(.accessory)
        }
    }

    private func tearDownWebView() {
        isFrontendReady = false
        pendingMenuActions.removeAll()

        if let token = observerToken {
            daemon.removeObserver(token)
            observerToken = nil
        }
        if let mToken = mediaBatchToken {
            daemon.removeMediaBatchObserver(mToken)
            mediaBatchToken = nil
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
        callBridgeJSON(functionName: "__VERSO_PUSH_SNAPSHOT__", payload: snapshot)
    }

    private func dispatchMenuActionToWebView(_ event: NativeMenuActionEventDTO) {
        callBridgeJSON(functionName: "__VERSO_MENU_ACTION__", payload: event)
    }

    /// Passes JSON payloads as structured WebKit arguments (zero script string interpolation, immune to U+2028/injection).
    private func callBridgeJSON<T: Encodable>(functionName: String, payload: T) {
        guard let wv = webView,
              let jsonData = try? JSONEncoder().encode(payload),
              let jsonText = String(data: jsonData, encoding: .utf8) else {
            return
        }
        wv.callAsyncJavaScript(
            "const fn = window[name]; if (typeof fn === 'function') { fn(JSON.parse(raw)); }",
            arguments: ["name": functionName, "raw": jsonText],
            in: nil,
            in: .page,
            completionHandler: nil
        )
    }

    private func callBridgeBoolean(functionName: String, value: Bool) {
        guard let wv = webView else { return }
        wv.callAsyncJavaScript(
            "const fn = window[name]; if (typeof fn === 'function') { fn(flag); }",
            arguments: ["name": functionName, "flag": value],
            in: nil,
            in: .page,
            completionHandler: nil
        )
    }
}
