import AppKit
import SwiftUI
import VersoMetadata
import VersoSystem
import WebKit

/// The window of Verso: its toolbar, its sidebar and its screens are native. The dialogs that are not native
/// yet run in a web view.
///
/// Closing the window frees the web view and its processes.
@MainActor
final class WebWindowController: NSObject, NSWindowDelegate {
    private static let frameAutosaveName = "VersoMainWindowFrame"
    private static let inspectorKey = "IsInspectorHidden"

    private unowned let daemon: DaemonController
    private(set) var model = WindowModel()
    private(set) var window: NSWindow?
    private var split: NSSplitViewController?
    private var content: MainContentController?
    private var inspectorItem: NSSplitViewItem?
    private(set) lazy var browser = PhotoBrowser(daemon: daemon)
    private(set) lazy var inspector = makeInspector()
    private(set) lazy var overview = makeOverview()
    private(set) lazy var organize = makeOrganize()
    private(set) lazy var photoMenu = PhotoMenu(windowController: self)
    /// What the web interface knows about the photos of the native screen.
    private var page = (follows: false, photos: [String](), selection: Set<String>())
    private var isPageUpdatePlanned = false
    private var noticeEnd: Task<Void, Never>?
    private lazy var toolbar = WindowToolbar(windowController: self)
    private(set) var webView: VersoWebView?
    private var bridgeRouter: BridgeRouter?
    private let sheets = WebSheets()
    private var stopObserving: [@MainActor () -> Void] = []
    private var lookTokens: [any NSObjectProtocol] = []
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
        split.splitView.autosaveName = "VersoWindowSplit"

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

        let snapshots = daemon.snapshots.add { [weak self] snapshot in
            self?.callBridge(functionName: "__VERSO_PUSH_SNAPSHOT__", json: snapshot.text)
        }
        let batches = daemon.photos.batches.add { [weak self] batch in
            self?.callBridgeJSON(functionName: "__VERSO_PUSH_MEDIA_BATCH__", payload: batch)
        }
        // What was changed here must not stay old in the page.
        let edits = daemon.photos.edits.add { [weak self] photos in
            guard let self, let ruleID = browser.source?.ruleID else { return }
            let batch = MediaMetadataBatchEventDTO(ruleID: ruleID, items: photos, isComplete: false)
            callBridgeJSON(functionName: "__VERSO_PUSH_MEDIA_BATCH__", payload: batch)
        }
        let drafts = daemon.drafts.changes.add { [weak self] in self?.showUnsaved() }
        showUnsaved()
        let progress = daemon.photoIndex.progressChanges.add { [weak self] progress in
            self?.model.analysis = progress
            self?.callBridgeJSON(functionName: "__VERSO_AI_PROGRESS__", payload: progress)
        }
        let states = daemon.stateChanges.add { [weak self] in self?.showState() }
        let photos = browser.changes.add { [weak self] in self?.follow($0) }
        stopObserving = [
            snapshots.cancel, batches.cancel, edits.cancel, drafts.cancel, progress.cancel, states.cancel, photos.cancel,
        ]
        lookTokens = SystemLook.observe { [weak self] in
            self?.webView?.evaluateJavaScript(SystemLook.script)
        }
        VoiceStoryController.shared.onTranscriptUpdate = { [weak self] event in
            self?.inspector.recorder.hear(event)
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
            dropPhotos: { [weak self] in self?.dropPhotos($0, on: $1) ?? false },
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

        let photos = PhotosViewController(windowController: self, browser: browser)
        let overviewPage = NSHostingController(rootView: OverviewView(
            overview: overview,
            model: model,
            actions: OverviewActions(
                open: { [weak self] in self?.open($0) },
                quickLook: { QuickLookController.shared.toggle([$0]) },
                reveal: { NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: $0)]) },
                makeBook: { [weak self] in self?.makeBook() },
                grantAccess: { [weak self] in self?.grantAccess() },
                sortInbox: { [weak self] in self?.sortInbox() }
            )
        ))
        overviewPage.sizingOptions = []
        let organizeActions = OrganizeActions(
            open: { [weak self] in self?.open($0) },
            showPhotos: { [weak self] in self?.showPhotos(of: $0) },
            reveal: { NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: $0)]) },
            copy: { NSPasteboard.general.replace(with: $0) },
            quickLook: { QuickLookController.shared.toggle([$0]) },
            run: { [weak self] in self?.run($0, on: $1) },
            newSubfolder: { [weak self] in self?.askForSubfolder() },
            sortInbox: { [weak self] in self?.sortInbox() }
        )
        let organizePage = NSHostingController(rootView: OrganizeView(
            organize: organize, browser: browser, model: model, actions: organizeActions,
            grantAccess: { [weak self] in self?.grantAccess() }
        ))
        organizePage.sizingOptions = []
        let content = MainContentController(photos: photos, overview: overviewPage, organize: organizePage, page: page)
        self.content = content
        photos.large.playingChanged = { [weak self] in self?.showContent() }
        let interface = NSSplitViewItem(viewController: content)

        let panel = NSHostingController(rootView: WindowPanel(
            model: model,
            photos: InspectorView(
                inspector: inspector,
                model: model,
                run: { [weak self] in self?.run($0, whileTyping: true) },
                canRun: { [weak self] in self?.canRun($0, whileTyping: true) == true },
                quickLook: { QuickLookController.shared.toggle([$0]) }
            ),
            organize: organize,
            organizeActions: organizeActions
        ))
        // A long text scrolls. It never makes the window larger.
        panel.sizingOptions = []
        let details = NSSplitViewItem(inspectorWithViewController: panel)
        details.minimumThickness = 280
        details.maximumThickness = 420
        details.canCollapse = true
        inspectorItem = details
        model.showsInspector = !UserDefaults.standard.bool(forKey: Self.inspectorKey)

        let split = NSSplitViewController()
        split.addSplitViewItem(sidebar)
        split.addSplitViewItem(interface)
        split.addSplitViewItem(details)
        showContent()
        return split
    }

    private func makeInspector() -> PhotoInspector {
        PhotoInspector(
            daemon: daemon,
            browser: browser,
            text: { [weak self] in self?.model.text ?? AppText(language: "fr") },
            say: { [weak self] in self?.show($0) },
            fail: { [weak self] in self?.showFailure($0) }
        )
    }

    private func makeOverview() -> FolderOverviewModel {
        FolderOverviewModel(daemon: daemon, browser: browser, inspector: inspector) { [weak self] in
            self?.model.text ?? AppText(language: "fr")
        }
    }

    private func makeOrganize() -> OrganizeModel {
        OrganizeModel(daemon: daemon) { [weak self] in self?.showFailure($0) }
    }

    private func showUnsaved() { browser.markUnsaved(daemon.drafts.unsavedPaths) }

    // MARK: - State

    /// Shows what the interface published about itself.
    func apply(_ update: WindowUpdate) {
        let before = model.screen
        model.apply(update)
        showTitle()
        openPhotos()
        if let follows = update.followsPhotos {
            // It starts without any photo.
            page = (follows, [], [])
            planPageUpdate()
        }
        if let chosen = update.selectedPhotos {
            page.selection = Set(chosen)
            browser.selectWhenListed(page.selection)
            planPageUpdate()
        }
        if let notice = update.notice { show(notice) }
        if let error = update.error { showError(error) }
        showContent()
        if model.screen != before { moveKeys() }
        toolbar.update(window?.toolbar)
    }

    private var showsPhotos: Bool { model.showsPhotos }

    /// The photos of the folder, ready before another screen opens some of them.
    private func openPhotos() {
        if let source = model.photoSource { browser.open(source) }
        // Nothing is chosen behind another screen: no command can change a photo that is not shown.
        if !showsPhotos { browser.select([]) }
        if model.activeTab == .organize { organize.open(model.selectedRule?.ruleID, model.openSubfolder) }
    }

    /// The folder, a part of it, or the photo that fills its place.
    private func showTitle() {
        guard showsPhotos, let photo = browser.largePhoto else {
            let folder = model.title.isEmpty ? "Verso" : model.title
            window?.title = model.openPart?.title(model.text) ?? folder
            window?.subtitle = model.openPart == nil ? model.subtitle : folder
            return
        }
        let details = PhotoDescription(photo: photo, text: model.text)
        window?.title = photo.filename
        window?.subtitle = [details.date, details.shortPlace].compactMap { $0 }.joined(separator: " · ")
    }

    /// The keys go to what appeared, unless a person is in the sidebar or in a field.
    private func moveKeys() {
        guard let window, let content, let webView else { return }
        let focus = window.firstResponder as? NSView
        let isInHiddenInspector = !model.hasInspector && inspectorItem.map {
            focus?.isDescendant(of: $0.viewController.view) == true
        } == true
        let isFree = focus == nil || focus?.isDescendant(of: content.view) == true
        guard isInHiddenInspector || (isFree && !(focus is NSText)) else { return }
        switch model.screen {
        case .photos: window.makeFirstResponder(content.photos.photosView)
        case .overview: window.makeFirstResponder(content.overview.view)
        case .organize: window.makeFirstResponder(content.organize.view)
        case .page: window.makeFirstResponder(webView)
        }
    }

    private func showContent() {
        guard let split, let inspectorItem else { return }
        content?.show(model.screen)
        overview.show(model.screen == .overview)
        split.splitViewItems[1].minimumThickness = switch model.screen {
        case .photos: 300
        case .overview: 460
        case .organize: 480
        // The web interface has no narrow layout.
        case .page: 560
        }
        let isCollapsed = !model.isInspectorVisible || largePhoto?.state.isPlaying == true
        if inspectorItem.isCollapsed != isCollapsed { inspectorItem.isCollapsed = isCollapsed }
    }

    func toggleInspector() {
        guard model.hasInspector else { return }
        largePhoto?.play(false)
        guard let inspectorItem else { return }
        model.showsInspector.toggle()
        UserDefaults.standard.set(!model.showsInspector, forKey: Self.inspectorKey)
        inspectorItem.animator().isCollapsed = !model.showsInspector
        toolbar.update(window?.toolbar)
    }

    /// What just happened, below the photos. VoiceOver says it too.
    private func show(_ notice: String) {
        noticeEnd?.cancel()
        model.notice = notice
        if let window {
            NSAccessibility.post(element: window, notification: .announcementRequested, userInfo: [
                .announcement: notice, .priority: NSAccessibilityPriorityLevel.medium.rawValue,
            ])
        }
        noticeEnd = Task { [weak self] in
            try? await Task.sleep(for: .seconds(8))
            if !Task.isCancelled { self?.model.notice = nil }
        }
    }

    /// When an access is missing, the alert also offers to change it.
    private func showFailure(_ error: any Error) {
        if let refusal = error as? PrivacyRefusal {
            PrivacyAlert.show(refusal.access, text: model.text, on: window)
        } else {
            showError(model.text.message(for: error))
        }
    }

    private func showError(_ message: String) {
        guard let window else { return }
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = model.text.actionFailed
        alert.informativeText = message
        alert.beginSheetModal(for: window)
    }

    // MARK: - Photos

    private func follow(_ change: PhotoBrowser.Change) {
        switch change {
        case .photos: planPageUpdate()
        case .details: showTitle()
        case .options: toolbar.update(window?.toolbar)
        case .large:
            showTitle()
            toolbar.update(window?.toolbar)
        case .selection:
            let photos = browser.selectedPhotos
            let formats = Dictionary(photos.map { (URL(fileURLWithPath: $0.filePath).pathExtension.lowercased(), $0) }) {
                first, _ in first
            }
            model.choosePhotos(photos.count, formats.values.map(\.filePath))
            showTitle()
            planPageUpdate()
        }
    }

    /// The arrows and the mouse can choose many photos in a row: the web interface hears the last ones.
    private func planPageUpdate() {
        guard page.follows, !isPageUpdatePlanned else { return }
        isPageUpdatePlanned = true
        Task {
            try? await Task.sleep(for: .milliseconds(20))
            isPageUpdatePlanned = false
            guard page.follows else { return }
            if browser.shownPaths != page.photos {
                page.photos = browser.shownPaths
                send(NativeMenuAction(.showPhotos, paths: page.photos))
            }
            if browser.awaited.isEmpty, browser.selection != page.selection {
                page.selection = browser.selection
                send(NativeMenuAction(.selectPhotos, paths: browser.selectedPhotos.map(\.filePath)))
            }
        }
    }

    /// A field of the window has the keys, or one of the web interface.
    var isEditingText: Bool {
        guard let focus = window?.firstResponder else { return model.isEditingText }
        if focus is NSText { return true }
        guard let webView, let view = focus as? NSView else { return false }
        return view.isDescendant(of: webView) && model.isEditingText
    }

    /// Whether the chosen photos allow this. Command-Delete belongs to the text while a person types.
    ///
    /// The buttons beside the fields also work in the meantime.
    func canRun(_ action: PhotoAction, whileTyping: Bool = false) -> Bool {
        guard isWindowOpen, model.showsPhotos, whileTyping || !isEditingText, model.canRun(action) else { return false }
        let photos = browser.selectedPhotos
        let hasPicture = photos.contains { $0.mediaKind == .photo }
        return switch action {
        case .removeFromAlbum: browser.canRemoveFromAlbum
        case .move: browser.canMovePhotos
        case .toggleFavorite, .rotateLeft, .rotateRight: hasPicture
        case .askFamily, .crop, .export, .tagFaces, .restoreColors, .splitScan:
            photos.contains { $0.mediaKind == .photo && !$0.isCloudEvicted }
        default: true
        }
    }

    var areFavorites: Bool {
        let photos = browser.selectedPhotos.filter { $0.mediaKind == .photo }
        return !photos.isEmpty && photos.allSatisfy { $0.rating == PhotoDescription.mostStars }
    }

    func run(_ action: PhotoAction, whileTyping: Bool = false) {
        guard canRun(action, whileTyping: whileTyping) else { return }
        switch action {
        case .open: browser.enlarge(!browser.isLarge)
        case .toggleFavorite: inspector.toggleFavorite()
        case .rotateLeft: inspector.rotate(degreesClockwise: 270)
        case .rotateRight: inspector.rotate(degreesClockwise: 90)
        case .splitScan: inspector.splitScan()
        case .quickLook: content?.photos.quickLook()
        case .reveal:
            NSWorkspace.shared.activateFileViewerSelecting(
                browser.selectedPhotos.map { URL(fileURLWithPath: $0.filePath) }
            )
        default: send(NativeMenuAction(.photoAction, value: action.rawValue))
        }
    }

    /// The chosen photos, or the chosen line of the recent activity.
    var canQuickLook: Bool { model.screen == .organize ? renamedFile != nil : canRun(.quickLook) }

    private var renamedFile: String? {
        organize.part == .activity && model.showsInspector ? organize.chosenActivity?.destinationPath : nil
    }

    func quickLook() {
        guard model.screen == .organize else { return run(.quickLook) }
        if let renamedFile { QuickLookController.shared.toggle([renamedFile]) }
    }

    /// The overview has nothing to search: its photos do.
    func find() {
        if model.screen == .overview { selectTab(.studio) }
        browser.enlarge(false)
        toolbar.beginSearch()
    }

    // MARK: - Organization

    var canCreateSubfolder: Bool { model.selectedRule != nil && browser.canMovePhotos }

    func askForSubfolder() {
        guard canCreateSubfolder, let content, let folder = model.selectedRule else { return }
        organize.open(folder.ruleID, model.openSubfolder)
        present(on: content) { close in
            NewSubfolderSheet(folder: folder.name, text: model.text, create: organize.createSubfolder, close: close)
        }
    }

    private func showPhotos(of subfolder: String) {
        guard let rule = model.selectedRule else { return }
        selectFolder("\(rule.id)/\(subfolder)")
        selectTab(.studio)
    }

    private func run(_ task: SubfolderTask, on subfolder: String) {
        guard let rule = model.selectedRule else { return }
        guard !subfolder.isEmpty else {
            return send(NativeMenuAction(.folderAction, ruleID: rule.ruleID, value: task.rawValue))
        }
        send(NativeMenuAction(.subfolderAction, ruleID: rule.ruleID, relativePath: subfolder, value: task.rawValue))
    }

    /// Shows a sheet, and gives it what closes it.
    private func present(on content: MainContentController, _ make: (@escaping () -> Void) -> some View) {
        let sheet = NSHostingController(rootView: AnyView(EmptyView()))
        sheet.rootView = AnyView(make { [weak content, weak sheet] in
            if let sheet { content?.dismiss(sheet) }
        })
        content.presentAsSheet(sheet)
    }

    // MARK: - Parts of a folder

    func selectTab(_ tab: WindowTab) {
        // The tab is already open when it shows a part of the folder.
        if tab == model.activeTab { show(part: nil) }
        send(NativeMenuAction(.selectTab, value: tab.rawValue))
    }

    /// Shows a part of the folder in the place of the screen that describes it.
    func open(_ part: FolderPart) { show(part: part) }

    private func show(part: FolderPart?) {
        guard part != model.openPart else { return }
        model.open(part)
        browser.enlarge(false)
        openPhotos()
        showTitle()
        showContent()
        moveKeys()
        toolbar.update(window?.toolbar)
    }

    var canGoBack: Bool { browser.isLarge || model.openPart != nil }

    func goBack() { browser.isLarge ? browser.enlarge(false) : show(part: nil) }

    /// The photos at the top of the folder go to its subfolders.
    private func sortInbox() {
        guard let rule = model.selectedRule else { return }
        send(NativeMenuAction(.folderAction, ruleID: rule.ruleID, value: "scan"))
    }

    var canMakeBook: Bool { isWindowOpen && model.screen != .page && browser.hasLocalPhotos }

    /// An album to print or to share, with the photos of the screen.
    func makeBook() {
        guard canMakeBook, let content else { return }
        let photos = (showsPhotos ? browser.shownPaths : browser.allPaths).compactMap(browser.photo).filter(\.isLocalPhoto)
        let years = photos.compactMap { $0.captureDateRaw.flatMap { Int($0.prefix(4)) } }
        let period = Set([years.min(), years.max()].compactMap { $0 }).sorted().map(String.init)
        let part = model.openPart?.title(model.text)
        let plan = BookPlan(
            paths: photos.map(\.filePath), title: part ?? model.title,
            subtitle: part == nil ? period.joined(separator: " – ") : model.title
        )
        present(on: content) { close in
            BookSheet(plan: plan, text: model.text, create: { [weak self] in await self?.create($0) ?? true }, close: close)
        }
    }

    private func create(_ book: SouvenirBookPayloadDTO) async -> Bool {
        do {
            let made = try await daemon.exports.exportBook(book)
            if !made.cancelled { show(model.text.bookCreated(made.photoCount)) }
            return !made.cancelled
        } catch {
            showFailure(error)
            return false
        }
    }

    // MARK: - One photo in large

    var largePhoto: LargePhotoController? { content?.photos.large }

    var canResizePictures: Bool { model.showsPhotos && (browser.isLarge || browser.layout == .grid) }

    func resizePictures(larger: Bool) {
        guard canResizePictures else { return }
        if browser.isLarge, let largePhoto {
            largePhoto.stage.zoom(to: largePhoto.stage.zoom * (larger ? 1.5 : 1 / 1.5), isAnimated: true)
        } else {
            browser.resizeTiles(to: browser.tileSize + (larger ? 40 : -40))
        }
    }

    /// Starts with the chosen photo, or with the first one.
    func toggleSlideshow() {
        guard let largePhoto else { return }
        if largePhoto.state.isPlaying { return largePhoto.play(false) }
        if browser.selection.isEmpty, let first = browser.shownPaths.first { browser.select([first]) }
        browser.enlarge(true)
        largePhoto.play(true)
    }

    func grantAccess() {
        guard let folder = model.selectedRule else { return }
        Task {
            await daemon.reauthorizeFolder(folder.ruleID)
            daemon.folders.pushSnapshot()
        }
    }

    func dropPhotos(_ urls: [URL], on item: SidebarFolder) -> Bool {
        let paths = urls.map(\.path)
        guard !paths.isEmpty, item.isSmart != true else { return false }
        if item.isSmart == false {
            struct Addition: Encodable, Sendable {
                let albumID: String
                let filePaths: [String]
            }
            // An album only holds photos of the watched folders.
            let watched = daemon.folders.state.folders.map { $0.path + "/" }
            let known = paths.filter { path in watched.contains { path.hasPrefix($0) } }
            guard !known.isEmpty else { return false }
            let addition = Addition(albumID: item.ruleID, filePaths: known)
            Task { await daemon.folders.change("addPhotosToAlbum", addition) }
            return true
        }
        struct Move: Encodable, Sendable {
            let ruleID: String
            let filePaths: [String]
            let relativePath: String
        }
        // A photo stays in its watched folder, where Command-Z can bring it back.
        guard let folder = daemon.folders.folder(item.ruleID), folder.targetMode == .subfolders,
              paths.allSatisfy({ $0.hasPrefix(folder.path + "/") }) else { return false }
        let move = Move(ruleID: item.ruleID, filePaths: paths, relativePath: item.relativePath ?? "")
        Task { await daemon.folders.change("movePhotos", move) }
        return true
    }

    /// Shows what the shared core and the photo analysis say.
    private func showState() {
        model.isWatchingPaused = daemon.folders.state.isGloballyPaused
        model.analysis = daemon.photoIndex.progress
        let text = AppText(language: daemon.language)
        if model.text != text {
            model.text = text
            if window != nil {
                window?.toolbar = toolbar.make()
                toolbar.update(window?.toolbar)
                content?.photos.showOptions()
            }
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

    func addFolders(_ urls: [URL]) {
        Task {
            guard let id = await daemon.addFolders(urls) else { return }
            send(NativeMenuAction(.folderAdded, ruleID: id))
        }
    }

    func selectFolder(_ id: String) {
        guard let (folder, request) = model.choose(id) else { return }
        openPhotos()
        showTitle()
        showContent()
        toolbar.update(window?.toolbar)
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

        // What was said until now stays with its photo.
        Task { [daemon] in _ = await daemon.finishStory() }
        VoiceStoryController.shared.onTranscriptUpdate = nil

        stopObserving.forEach { $0() }
        stopObserving = []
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

        noticeEnd?.cancel()
        overview.close()
        organize.close()
        inspector.close()
        inspectorItem = nil
        content?.photos.close()
        content = nil
        browser.close()
        window?.toolbar = nil
        window?.contentViewController = nil
        split = nil
        webView = nil
        bridgeRouter = nil
        window = nil
        model = WindowModel()
        page = (false, [], [])
        browser = PhotoBrowser(daemon: daemon)
        inspector = makeInspector()
        overview = makeOverview()
        organize = makeOrganize()
        toolbar = WindowToolbar(windowController: self)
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
