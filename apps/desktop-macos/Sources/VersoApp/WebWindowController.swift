import AppKit
import SwiftUI
import VersoSystem
import WebKit

/// The window of Verso: a native toolbar and sidebar around the interface, which runs in a web view.
///
/// Closing the window frees the web view and its processes.
@MainActor
final class WebWindowController: NSObject, NSWindowDelegate {
    private static let frameAutosaveName = "VersoMainWindowFrame"

    private unowned let daemon: DaemonController
    private(set) var model = WindowModel()
    private(set) var window: NSWindow?
    private var split: NSSplitViewController?
    private lazy var toolbar = WindowToolbar(windowController: self)
    private(set) var webView: VersoWebView?
    private var bridgeRouter: BridgeRouter?
    private let sheets = WebSheets()
    private var observerToken: UUID?
    private var stateToken: UUID?
    private var lookTokens: [any NSObjectProtocol] = []
    private var mediaBatchToken: UUID?
    private var aiProgressToken: UUID?
    private var isFrontendReady = false
    private var pendingMenuActions: [NativeMenuAction] = []

    init(daemon: DaemonController) {
        self.daemon = daemon
        super.init()
    }

    var isWindowOpen: Bool {
        window != nil
    }

    func showWindow() {
        NSApp.setActivationPolicy(.regular)
        if window == nil { makeWindow() }
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    /// Creates the window and loads the interface, without showing it yet.
    func makeWindow() {
        let contentController = WKUserContentController()
        contentController.addUserScript(
            WKUserScript(source: SystemLook.script, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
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

        let wv = VersoWebView(frame: .zero, configuration: config)
        wv.setValue(false, forKey: "drawsBackground")
        wv.uiDelegate = sheets
        wv.onFolderDragChange = { [weak self] isOver in
            self?.callBridgeBoolean(functionName: "__VERSO_DRAG_HOVER__", value: isOver)
        }
        wv.onFoldersDropped = { [weak self] in self?.addFolders($0) }

        showState()
        let split = makeSplitView(around: wv)
        let win = NSWindow(contentViewController: split)
        win.identifier = .main
        win.styleMask = [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView]
        win.toolbarStyle = .unified
        win.toolbar = toolbar.make()
        win.title = daemon.folders.state.folders.first?.name ?? "Verso"
        win.collectionBehavior.insert(.fullScreenPrimary)
        win.isReleasedWhenClosed = false
        win.minSize = NSSize(width: 860, height: 580)
        win.setContentSize(NSSize(width: 1160, height: 760))
        win.delegate = self
        if !win.setFrameUsingName(Self.frameAutosaveName) {
            win.center()
        }
        win.setFrameAutosaveName(Self.frameAutosaveName)
        // Used until the person moves the divider: macOS then restores its position.
        split.splitView.setPosition(240, ofDividerAt: 0)
        split.splitView.autosaveName = "VersoMainSplit"

        self.webView = wv
        self.split = split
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
            self?.model.analysis = progress
            self?.callBridgeJSON(functionName: "__VERSO_AI_PROGRESS__", payload: progress)
        }
        stateToken = daemon.addStateChangeObserver { [weak self] in self?.showState() }
        lookTokens = SystemLook.observe { [weak self] in
            self?.webView?.evaluateJavaScript(SystemLook.script)
        }
        VoiceStoryController.shared.onTranscriptUpdate = { [weak self] event in
            self?.callBridgeJSON(functionName: "__VERSO_VOICE_TRANSCRIPT__", payload: event)
        }
    }

    /// The sidebar, and the interface below the toolbar.
    private func makeSplitView(around page: WKWebView) -> NSSplitViewController {
        let actions = SidebarActions(
            select: { [weak self] in self?.selectFolder($0) },
            run: { [weak self] action, folder in
                self?.send(NativeMenuAction(.folderAction, ruleID: folder.ruleID, value: action.id))
            },
            addFolder: { [weak self] in self?.addFolder() },
            addFolders: { [weak self] in self?.addFolders($0) },
            toggleWatching: { [weak self] in
                Task { await self?.daemon.togglePause() }
            },
            toggleAnalysis: { [weak self] in
                guard let index = self?.daemon.photoIndex else { return }
                _ = index.setPaused(!index.progress.isPaused)
            }
        )
        let sidebar = NSSplitViewItem(
            sidebarWithViewController: NSHostingController(rootView: SidebarView(model: model, actions: actions))
        )
        sidebar.minimumThickness = 190
        sidebar.maximumThickness = 360

        let content = NSViewController()
        content.view = NSView()
        page.translatesAutoresizingMaskIntoConstraints = false
        content.view.addSubview(page)
        let area = content.view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            page.topAnchor.constraint(equalTo: area.topAnchor),
            page.bottomAnchor.constraint(equalTo: area.bottomAnchor),
            page.leadingAnchor.constraint(equalTo: area.leadingAnchor),
            page.trailingAnchor.constraint(equalTo: area.trailingAnchor),
        ])
        let interface = NSSplitViewItem(viewController: content)
        interface.minimumThickness = 560

        let split = NSSplitViewController()
        split.addSplitViewItem(sidebar)
        split.addSplitViewItem(interface)
        return split
    }

    // MARK: - State

    /// Shows what the interface published about itself.
    func apply(_ update: WindowUpdate) {
        model.apply(update)
        window?.title = model.title.isEmpty ? "Verso" : model.title
        window?.subtitle = model.subtitle
        toolbar.update(window?.toolbar)
    }

    /// Shows what the shared core and the photo analysis say.
    private func showState() {
        model.isWatchingPaused = daemon.folders.state.isGloballyPaused
        model.analysis = daemon.photoIndex.progress
        let text = AppText(language: daemon.language)
        if model.text != text {
            model.text = text
            if window != nil { window?.toolbar = toolbar.make() }
        }
    }

    var canUndo: Bool { daemon.hasUndoableActivity }
    /// No sheet and no other window is in front of the interface.
    var isFrontmost: Bool { window?.isKeyWindow == true }
    var isFullScreen: Bool { window?.styleMask.contains(.fullScreen) == true }
    var isSidebarVisible: Bool { split?.splitViewItems.first?.isCollapsed == false }

    // MARK: - Actions

    func toggleSidebar() { split?.toggleSidebar(nil) }
    func toggleFullScreen() { window?.toggleFullScreen(nil) }

    func addFolder() {
        Task {
            guard let id = await daemon.pickAndAddFolder() else { return }
            showWindow()
            send(NativeMenuAction(.folderAdded, ruleID: id))
        }
    }

    private func addFolders(_ urls: [URL]) {
        Task {
            guard let id = await daemon.addFolders(urls) else { return }
            send(NativeMenuAction(.folderAdded, ruleID: id))
        }
    }

    private func selectFolder(_ id: String) {
        guard let (folder, request) = model.choose(id) else { return }
        send(NativeMenuAction(
            .selectFolder,
            ruleID: folder.ruleID,
            relativePath: folder.relativePath,
            request: request
        ))
    }

    func markFrontendReady() {
        isFrontendReady = true
        callBridgeJSON(functionName: "__VERSO_AI_PROGRESS__", payload: daemon.photoIndex.progress)
        guard !pendingMenuActions.isEmpty else { return }
        let queued = pendingMenuActions
        pendingMenuActions.removeAll()
        for event in queued {
            dispatchMenuActionToWebView(event)
        }
    }

    /// Sends a choice to the interface, and opens the window when it is closed.
    func send(_ event: NativeMenuAction) {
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

    func windowWillClose(_ notification: Notification) {
        window?.saveFrame(usingName: Self.frameAutosaveName)
        tearDownWebView()
        daemon.hideFromDockWhenIdle()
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

        if let token = stateToken {
            daemon.removeStateChangeObserver(token)
            stateToken = nil
        }
        SystemLook.stopObserving(lookTokens)
        lookTokens = []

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

        window?.toolbar = nil
        window?.contentViewController = nil
        split = nil
        webView = nil
        bridgeRouter = nil
        window = nil
        model = WindowModel()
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

    private func dispatchMenuActionToWebView(_ event: NativeMenuAction) {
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
