import AppKit
import Foundation
import UniformTypeIdentifiers
import VersoMetadata
import VersoSystem
import WebKit

/// Host view wrapping WKWebView to intercept native titlebar dragging (`TitlebarHostContainerView`) and Finder folder drag-and-drop cleanly across the window.
@MainActor
final class FolderDropContainerView: TitlebarHostContainerView {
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
    private var window: VersoWindow?
    private(set) var webView: VersoWebView?
    private var bridgeRouter: BridgeRouter?
    private let sheets = WebSheets()
    private var observerToken: UUID?
    private var mediaBatchToken: UUID?
    private var aiProgressToken: UUID?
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
        contentController.addScriptMessageHandler(sheets, contentWorld: .page, name: WebSheets.handlerName)

        let config = WKWebViewConfiguration()
        config.userContentController = contentController
        // The interface opens a sheet from an effect of React, not directly from a click.
        config.preferences.javaScriptCanOpenWindowsAutomatically = true

        if let webRoot = resolveWebRootDirectory() {
            config.setURLSchemeHandler(VersoAssetSchemeHandler(rootDirectory: webRoot), forURLScheme: "verso")
        }

        let initialRect = NSRect(x: 0, y: 0, width: 1160, height: 760)
        let wv = VersoWebView(frame: initialRect, configuration: config)
        wv.autoresizingMask = [.width, .height]
        wv.setValue(false, forKey: "drawsBackground")
        wv.uiDelegate = sheets

        let dropContainer = FolderDropContainerView(frame: initialRect)
        dropContainer.autoresizingMask = [.width, .height]
        dropContainer.addSubview(wv)

        dropContainer.onDragHoverChanged = { [weak self] hovering in
            self?.callBridgeBoolean(functionName: "__VERSO_DRAG_HOVER__", value: hovering)
        }
        dropContainer.onFoldersDropped = { [weak self] urls in
            Task { @MainActor [weak self] in
                guard let self else { return }
                if let addedID = await self.daemon.addFolders(urls) {
                    self.sendMenuAction("selectRule", addedRuleID: addedID)
                }
            }
        }

        let win = VersoWindow(
            contentRect: initialRect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        // Per Apple HIG Toolbars/Windows: title reflects active context while hiding duplicate native title text.
        win.title = daemon.folders.state.folders.first?.name ?? ""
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
            self?.callBridge(functionName: "__VERSO_PUSH_SNAPSHOT__", json: snapshot.text)
        }
        mediaBatchToken = daemon.addMediaBatchObserver { [weak self] batch in
            self?.callBridgeJSON(functionName: "__VERSO_PUSH_MEDIA_BATCH__", payload: batch)
        }
        aiProgressToken = daemon.photoIndex.addObserver { [weak self] progress in
            self?.callBridgeJSON(functionName: "__VERSO_AI_PROGRESS__", payload: progress)
        }
        VoiceStoryController.shared.onTranscriptUpdate = { [weak self] event in
            self?.callBridgeJSON(functionName: "__VERSO_VOICE_TRANSCRIPT__", payload: event)
        }

        win.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func updateWindowTitle(_ title: String) {
        window?.title = title
    }

    func beginWindowDrag() {
        _ = window?.beginChromeDrag()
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
        callBridgeJSON(functionName: "__VERSO_AI_PROGRESS__", payload: daemon.photoIndex.progress)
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
        if daemon.folders.state.showMenuBarExtra {
            // Return to menu-bar-only accessory mode so zero Dock/GPU surface stays allocated while idle.
            NSApp.setActivationPolicy(.accessory)
        }
    }

    private func tearDownWebView() {
        isFrontendReady = false
        pendingMenuActions.removeAll()

        _ = VoiceStoryController.shared.stopDictation()
        VoiceStoryController.shared.onTranscriptUpdate = nil

        if let token = observerToken {
            daemon.removeObserver(token)
            observerToken = nil
        }
        if let mToken = mediaBatchToken {
            daemon.removeMediaBatchObserver(mToken)
            mediaBatchToken = nil
        }
        if let pToken = aiProgressToken {
            daemon.photoIndex.removeObserver(pToken)
            aiProgressToken = nil
        }

        sheets.closeAll()
        if let wv = webView {
            wv.stopLoading()
            wv.configuration.userContentController.removeScriptMessageHandler(
                forName: WebSheets.handlerName,
                contentWorld: .page
            )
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
            .appendingPathComponent("apps/web/dist", isDirectory: true)
        if FileManager.default.fileExists(atPath: cwdWebDir.appendingPathComponent("index.html").path) {
            return cwdWebDir
        }

        return nil
    }

    private func dispatchMenuActionToWebView(_ event: NativeMenuActionEventDTO) {
        callBridgeJSON(functionName: "__VERSO_MENU_ACTION__", payload: event)
    }

    /// Passes JSON payloads as structured WebKit arguments (zero script string interpolation, immune to U+2028/injection).
    private func callBridgeJSON<T: Encodable>(functionName: String, payload: T) {
        guard let data = try? JSONEncoder().encode(payload) else { return }
        callBridge(functionName: functionName, json: String(decoding: data, as: UTF8.self))
    }

    private func callBridge(functionName: String, json: String) {
        webView?.callAsyncJavaScript(
            "const fn = window[name]; if (typeof fn === 'function') { fn(JSON.parse(raw)); }",
            arguments: ["name": functionName, "raw": json],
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
