import AppKit
import SwiftUI
import VersoMetadata
import VersoSystem

/// The window of Verso: its toolbar, its sidebar, its screens and its sheets.
///
/// What a person does with a folder is in `FolderCommands.swift`, and with photos in `PhotoCommands.swift`.
@MainActor
final class MainWindowController: NSObject, NSWindowDelegate {
    private static let frameAutosaveName = "VersoMainWindowFrame"
    private static let inspectorKey = "IsInspectorHidden"
    private static let openFolderKey = "OpenFolder"
    private static let openTabKey = "OpenTab"

    unowned let daemon: DaemonController
    private let settings: UserDefaults
    private(set) var model = WindowModel()
    private(set) var window: NSWindow?
    private(set) var split: NSSplitViewController?
    private(set) var content: MainContentController?
    /// What the core said last about the folders and the albums.
    private(set) var library: WatchedLibrary?
    /// The problem that the window already shows.
    private var shownProblem: String?
    /// What the window asked from the core last.
    private var lastCommand: String?
    private var inspectorItem: NSSplitViewItem?
    private(set) lazy var browser = PhotoBrowser(daemon: daemon)
    private(set) lazy var inspector = makeInspector()
    private(set) lazy var overview = makeOverview()
    private(set) lazy var organize = makeOrganize()
    private(set) lazy var photoMenu = PhotoMenu(windowController: self)
    private var noticeEnd: Task<Void, Never>?
    private var noticeDate = Date.distantPast
    /// The latest answer that was told, or when the window opened.
    private var lastAnswer = Date.distantPast
    /// The last name that was corrected on every photo of a person.
    var correctedPerson: (wrong: String, right: String)?
    /// The latest undo or redo.
    private var replaying: Task<Void, Never>?
    private lazy var toolbar = WindowToolbar(windowController: self)
    private var stopObserving: [@MainActor () -> Void] = []
    private var lastUpdateLook: Date?
    private lazy var updates = UpdateWindowController(daemon: daemon, windowController: self)
    /// A version of Verso can be downloaded, or the person does not want it.
    let releaseNews = Observers<Void>()
    /// The settings hold the backup.
    var backUp: () -> Void = {}
    /// Welcomes someone new, or says what an update brought, when the window opens. Not in the tests.
    var introducesItself = false

    /// `settings` remembers the open folder.
    init(daemon: DaemonController, settings: UserDefaults = .standard) {
        self.daemon = daemon
        self.settings = settings
        super.init()
        model.text = AppText(language: daemon.language)
    }

    var isWindowOpen: Bool {
        window != nil
    }

    /// A sheet asks for an answer first: nothing changes behind it.
    var hasSheet: Bool { window?.attachedSheet != nil }

    /// Whether the menus can act on what the window shows.
    var takesCommands: Bool { isWindowOpen && !hasSheet }

    func showWindow() {
        NSApp.setActivationPolicy(.regular)
        if window == nil { makeWindow() }
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    /// Creates the window, without showing it yet.
    func makeWindow() {
        showState()
        let split = makeSplitView()
        let win = NSWindow(contentViewController: split)
        win.identifier = .main
        win.styleMask = [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView]
        win.toolbarStyle = .unified
        toolbar.renew(in: win)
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

        self.split = split
        self.window = win

        let library = daemon.libraryChanges.add { [weak self] answer in
            if let library = WatchedLibrary.read(answer) { self?.show(library) }
        }
        let drafts = daemon.drafts.changes.add { [weak self] in self?.showUnsaved() }
        showUnsaved()
        let progress = daemon.photoIndex.progressChanges.add { [weak self] in self?.model.analysis = $0 }
        let states = daemon.stateChanges.add { [weak self] in self?.showState() }
        let photos = browser.changes.add { [weak self] in self?.follow($0) }
        let years = daemon.contactYears.news.add { [weak self] count in
            guard let self else { return }
            inspector.editor.say(model.text.yearsTaken(count))
        }
        lastAnswer = .now
        let steps = daemon.stepChanges.add { [weak self] in
            self?.forgetOldUndo()
            self?.tellAnswer()
        }
        stopObserving = [steps.cancel, library.cancel, drafts.cancel, progress.cancel, states.cancel, photos.cancel, years.cancel]
        VoiceStoryController.shared.onTranscriptUpdate = { [weak self] in self?.inspector.recorder.hear($0) }
        Task { await readLibrary() }
        // The person can come back from installing an app.
        let activation = NotificationCenter.default.addObserver(
            forName: NSApplication.didBecomeActiveNotification, object: nil, queue: .main
        ) { [weak self] _ in MainActor.assumeIsolated { self?.lookForNewApps() } }
        stopObserving.append { NotificationCenter.default.removeObserver(activation) }
        lookForNewApps()
    }

    /// The sidebar, and the interface below the toolbar.
    private func makeSplitView() -> NSSplitViewController {
        let actions = SidebarActions(
            select: { [weak self] in self?.selectFolder($0) },
            run: { [weak self] in self?.run($0, on: $1) },
            addFolder: { [weak self] in self?.addFolder() },
            addFolders: { [weak self] in self?.addFolders($0) },
            dropPhotos: { [weak self] in self?.dropPhotos($0, on: $1) ?? false },
            toggleWatching: { [weak self] in
                Task { await self?.daemon.togglePause() }
            },
            toggleAnalysis: { [weak self] in
                guard let index = self?.daemon.photoIndex else { return }
                _ = index.setPaused(!index.progress.isPaused)
            },
            useBattery: { [weak self] in self?.daemon.photoIndex.useBattery() },
            showUpdate: { [weak self] in self?.showUpdate() },
            renameAlbum: { [weak self] in self?.nameAlbum($0, $1) }
        )
        let sidebar = NSSplitViewItem(
            sidebarWithViewController: NSHostingController(rootView: SidebarView(model: model, actions: actions).readable())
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
                sortInbox: { [weak self] in self?.sortInbox() },
                merge: { [weak self] in await self?.merge($0) ?? true },
                backUp: backUp
            )
        ).readable())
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
        ).readable())
        organizePage.sizingOptions = []
        let noFolder = NSHostingController(rootView: NoFolderView(
            model: model,
            addFolder: { [weak self] in self?.addFolder() },
            addFolders: { [weak self] in self?.addFolders($0) }
        ).readable())
        noFolder.sizingOptions = []
        let content = MainContentController(
            photos: photos, overview: overviewPage, organize: organizePage, noFolder: noFolder
        )
        self.content = content
        photos.large.playingChanged = { [weak self] in self?.showContent() }
        let interface = NSSplitViewItem(viewController: content)

        let panel = NSHostingController(rootView: WindowPanel(
            model: model,
            photos: InspectorView(
                inspector: inspector,
                model: model,
                run: { [weak self] in self?.press($0) },
                canRun: { [weak self] in self?.canPress($0) == true },
                quickLook: { QuickLookController.shared.toggle([$0]) },
                rename: { [weak self] in self?.rename($0, to: $1) },
                nameFaces: { [weak self] in self?.nameFaces(from: $0) }
            ),
            organize: organize,
            organizeActions: organizeActions
        ).readable())
        // A long text scrolls. It never makes the window larger.
        panel.sizingOptions = []
        let details = NSSplitViewItem(inspectorWithViewController: panel)
        details.minimumThickness = Self.leastInspectorWidth
        details.maximumThickness = 420
        details.canCollapse = true
        inspectorItem = details
        model.showsInspector = !settings.bool(forKey: Self.inspectorKey)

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
            say: { [weak self] in self?.show($0, canUndo: $1) },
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

    /// Asks the core for the folders and the albums.
    func readLibrary() async {
        do {
            if let library = WatchedLibrary.read(try await daemon.folders.snapshot()) { show(library) }
        } catch {
            showFailure(error)
        }
    }

    private func show(_ library: WatchedLibrary) {
        guard isWindowOpen else { return }
        let (isFirst, before) = (self.library == nil, model.screen)
        self.library = library
        model.show(library)
        if isFirst { reopen() }
        refresh(from: before)
        if isFirst, introducesItself { introduce() }
        // The next problem can come from somewhere else, such as the panel of the Organization.
        if library.lastError == nil { lastCommand = nil }
        guard library.lastError != shownProblem else { return }
        shownProblem = library.lastError
        if let problem = library.lastError {
            showError(problem, of: lastCommand)
            Task { await daemon.folders.change("dismissError", [String: String]()) }
        }
    }

    /// Shows the folder and the tab of the last time. The folder can be gone.
    private func reopen() {
        guard let id = settings.string(forKey: Self.openFolderKey), model.has(id) else { return }
        model.choose(id)
        if let tab = settings.string(forKey: Self.openTabKey).flatMap(WindowTab.init) { model.choose(tab) }
    }

    /// Everything that depends on the open folder and its tab.
    private func refresh(from before: WindowModel.Screen) {
        openPhotos()
        showTitle()
        showContent()
        if model.screen != before { moveKeys() }
        toolbar.update(window)
        guard model.isReady, let id = model.selectedFolderID else { return }
        settings.set(id, forKey: Self.openFolderKey)
        settings.set(model.activeTab.rawValue, forKey: Self.openTabKey)
    }

    /// Runs a change of the shared core. Nothing when it was refused: the window then says why.
    @discardableResult
    func change(_ command: String, _ payload: some Encodable & Sendable) async -> WatchedLibrary? {
        lastCommand = command
        do {
            let after = WatchedLibrary.read(try await daemon.change(command, payload))
            return after?.lastError == nil ? after : nil
        } catch {
            showFailure(error, of: command)
            return nil
        }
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
        guard let window, let content else { return }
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
        case .noFolder: break
        }
    }

    private func showContent() {
        guard let split, let inspectorItem else { return }
        content?.show(model.screen)
        overview.show(model.screen == .overview)
        inspector.show(model.screen == .photos)
        let least: Double = switch model.screen {
        case .photos: 300
        case .overview: 460
        case .organize: 480
        case .noFolder: 300
        }
        // The panel closes before the window has to grow.
        let sidebar = split.splitViewItems[0]
        let others = (sidebar.isCollapsed ? 0 : sidebar.viewController.view.frame.width) + inspectorItem.minimumThickness
        let isTooNarrow = model.hasInspector && window.map { $0.contentLayoutRect.width < least + others } == true
        if model.isTooNarrow != isTooNarrow { model.isTooNarrow = isTooNarrow }
        split.splitViewItems[1].minimumThickness = least
        let isCollapsed = !model.isInspectorVisible || largePhoto?.state.isPlaying == true
        if inspectorItem.isCollapsed != isCollapsed { inspectorItem.isCollapsed = isCollapsed }
    }

    func toggleInspector() {
        guard model.hasInspector else { return }
        largePhoto?.play(false)
        guard let inspectorItem else { return }
        model.showsInspector = !model.isInspectorVisible
        model.isTooNarrow = false
        settings.set(!model.showsInspector, forKey: Self.inspectorKey)
        inspectorItem.animator().isCollapsed = !model.showsInspector
        toolbar.update(window)
    }

    /// Larger texts need more room.
    private static var leastInspectorWidth: CGFloat { TextSize.shared.scale == .large ? 330 : 280 }

    /// What just happened, below the photos. VoiceOver says it too.
    func show(_ notice: String, canUndo: Bool = false) {
        show(notice, action: canUndo ? NoticeAction(title: model.text.undo, isUndo: true) { [weak self] in self?.undo() } : nil)
    }

    func show(_ notice: String, action: NoticeAction?) {
        noticeEnd?.cancel()
        noticeDate = .now
        model.noticeAction = action
        model.notice = notice
        if let window {
            NSAccessibility.post(element: window, notification: .announcementRequested, userInfo: [
                .announcement: notice, .priority: NSAccessibilityPriorityLevel.medium.rawValue,
            ])
        }
        noticeEnd = Task { [weak self] in
            // Someone who reads slowly still has time to click.
            try? await Task.sleep(for: .seconds(action == nil ? 8 : 20))
            if !Task.isCancelled { self?.model.notice = nil }
        }
    }

    /// The button of a notice only undoes what the notice says: a later action takes it away.
    private func forgetOldUndo() {
        guard model.noticeAction?.isUndo == true else { return }
        if latestAction.map({ $0 > noticeDate }) != false { model.noticeAction = nil }
    }

    /// When the action that Undo takes back was done.
    private var latestAction: Date? {
        daemon.steps.undoAt.flatMap { try? Date($0, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)) }
    }

    /// A suggestion that was refused leaves the screen: the person can take it back, wherever it was.
    private func tellAnswer() {
        guard daemon.steps.undo == .answer, let latestAction, latestAction > lastAnswer else { return }
        lastAnswer = latestAction
        show(model.text.answerKept, canUndo: true)
    }

    /// The photos of a person whose name was corrected have the other name again: their page follows.
    private func followPerson(in changed: [MediaMetadataSummary]) {
        guard let (wrong, right) = correctedPerson, let open = model.openPerson, [wrong, right].contains(open),
              !browser.search.isActive
        else { return }
        let paths = Set(changed.map(\.filePath))
        let isGone = changed.allSatisfy { !$0.people.contains(open) && !$0.faceRegions.map(\.name).contains(open) }
        guard isGone, paths.isSuperset(of: browser.shownPaths) else { return }
        let other = open == right ? wrong : right
        other.isEmpty ? goBack() : self.open(.person(other))
    }

    /// When an access is missing, the alert also offers to change it.
    func showFailure(_ error: any Error, of command: String? = nil) {
        if let refusal = error as? PrivacyRefusal {
            PrivacyAlert.show(refusal.access, text: model.text, on: window)
        } else {
            showError(model.text.message(for: error), of: command)
        }
    }

    /// `command` is what the person asked for: the title says that it did not happen.
    func showError(_ message: String, of command: String? = nil) {
        guard let window else { return }
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = model.text.failed(command)
        alert.informativeText = message
        alert.beginSheetModal(for: window.frontmostSheet)
    }

    // MARK: - Photos

    private func follow(_ change: PhotoBrowser.Change) {
        switch change {
        case .photos: break
        case .details: showPhotoState()
        case .options: toolbar.update(window)
        case .large:
            showTitle()
            toolbar.update(window)
        case .selection:
            let photos = browser.selectedPhotos
            let formats = Dictionary(photos.map { (URL(fileURLWithPath: $0.filePath).pathExtension.lowercased(), $0) }) {
                first, _ in first
            }
            model.choosePhotos(photos.count, formats.values.map(\.filePath))
            showPhotoState()
        }
    }

    /// The title and the buttons speak of the photo that is open in large.
    private func showPhotoState() {
        showTitle()
        if browser.isLarge { toolbar.update(window) }
    }

    var isEditingText: Bool { window?.firstResponder is NSText }

    /// Whether the chosen photos allow this. Command-Delete belongs to the text while a person types.
    ///
    /// The buttons beside the fields also work in the meantime.
    func canRun(_ action: PhotoAction, whileTyping: Bool = false) -> Bool {
        guard takesCommands, model.showsPhotos, whileTyping || !isEditingText, model.canRun(action) else { return false }
        let photos = browser.selectedPhotos
        let hasPicture = photos.contains { $0.mediaKind == .photo }
        return switch action {
        case .removeFromAlbum: browser.canRemoveFromAlbum
        case .move: browser.canMovePhotos
        case .changePerson: model.openPerson != nil
        case .editElsewhere: photos.contains(where: \.isLocalPhoto)
        case .toggleFavorite, .rotateLeft, .rotateRight: hasPicture
        case .askFamily, .crop, .export, .print, .tagFaces, .restoreColors, .splitScan:
            photos.contains { $0.mediaKind == .photo && !$0.isCloudEvicted }
        default: true
        }
    }

    var areFavorites: Bool {
        let photos = browser.selectedPhotos.filter { $0.mediaKind == .photo }
        return !photos.isEmpty && photos.allSatisfy { $0.rating == PhotoDescription.mostStars }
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

    func find() {
        browser.enlarge(false)
        toolbar.beginSearch()
    }

    // MARK: - Organization

    private func showPhotos(of subfolder: String) {
        guard let rule = model.selectedRule else { return }
        selectFolder("\(rule.id)/\(subfolder)")
        selectTab(.studio)
    }

    /// Shows a sheet, and gives it what closes it.
    func present(_ make: (@escaping () -> Void) -> some View) {
        guard let content else { return }
        var close = {}
        let sheet = NSHostingController(rootView: make { close() }.readable())
        close = { [weak content, weak sheet] in
            if let sheet { content?.dismiss(sheet) }
        }
        // The sheet opens at its size, instead of growing from nothing.
        sheet.view.layoutSubtreeIfNeeded()
        content.presentAsSheet(sheet)
    }

    /// What the person typed is in the photos before the app closes.
    func finishSaving() async {
        if isWindowOpen { await inspector.finishSaving() }
    }

    func ask(_ question: NameQuestion, answer: @escaping (String) -> Void) {
        present { NameSheet(question: question, text: model.text, answer: answer, close: $0) }
    }

    // MARK: - Parts of a folder

    func selectTab(_ tab: WindowTab) {
        if window == nil { showWindow() }
        // The tab is already open when it shows a part of the folder.
        if tab == model.activeTab { return show(part: nil) }
        let before = model.screen
        browser.enlarge(false)
        model.choose(tab)
        refresh(from: before)
    }

    /// Shows a part of the folder in the place of the screen that describes it.
    func open(_ part: FolderPart) { show(part: part) }

    private func show(part: FolderPart?) {
        guard part != model.openPart else { return }
        let before = model.screen
        model.open(part)
        browser.enlarge(false)
        refresh(from: before)
    }

    var canGoBack: Bool { browser.isLarge || model.openPart != nil }

    func goBack() { browser.isLarge ? browser.enlarge(false) : show(part: nil) }

    private func sortInbox() {
        guard let rule = model.selectedRule else { return }
        Task { await sortInbox(of: rule) }
    }

    var canMakeBook: Bool { isWindowOpen && model.screen != .noFolder && browser.hasLocalPhotos }

    /// An album to print or to share, with the photos of the screen.
    func makeBook() {
        guard canMakeBook else { return }
        let photos = (showsPhotos ? browser.shownPaths : browser.allPaths).compactMap(browser.photo).filter(\.isLocalPhoto)
        let years = photos.compactMap { $0.captureDateRaw.flatMap { Int($0.prefix(4)) } }
        let period = Set([years.min(), years.max()].compactMap { $0 }).sorted().map(String.init)
        let part = model.openPart?.title(model.text)
        let plan = BookPlan(
            paths: photos.map(\.filePath), title: part ?? model.title,
            subtitle: part == nil ? period.joined(separator: " – ") : model.title
        )
        present { close in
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

    /// Shows what the shared core and the photo analysis say.
    private func showState() {
        model.isWatchingPaused = daemon.folders.state.isGloballyPaused
        model.analysis = daemon.photoIndex.progress
        if TextSize.shared.follow(daemon.folders.state.preferences.textScale) {
            content?.photos.showTexts()
            if window != nil { inspectorItem?.minimumThickness = Self.leastInspectorWidth }
        }
        let text = AppText(language: daemon.language)
        if model.text != text {
            model.text = text
            content?.photos.showTexts()
            if window != nil {
                toolbar.renew(in: window)
            }
        }
    }

    /// What Undo and Redo do next.
    var steps: ActionSteps { daemon.steps }
    /// No sheet and no other window is in front of the interface.
    var isFrontmost: Bool { window?.isKeyWindow == true }
    var isFullScreen: Bool { window?.styleMask.contains(.fullScreen) == true }
    var isSidebarVisible: Bool { split?.splitViewItems.first?.isCollapsed == false }

    // MARK: - Actions

    func toggleSidebar() { split?.toggleSidebar(nil) }
    func toggleFullScreen() { window?.toggleFullScreen(nil) }

    func selectFolder(_ id: String) {
        let before = model.screen
        guard model.choose(id) else { return }
        refresh(from: before)
    }

    /// Undoes the last action, whatever it changed.
    func undo() {
        afterReplay { [self] in
            inspector.forgetSimilar()
            // The chosen photos stay chosen under the name that comes back.
            let last = library.map { $0.recentActivity.prefix($0.undoableCount) } ?? []
            let chosen = last.filter { browser.chosen.contains($0.destinationPath) }.map(\.originalPath)
            await replay(nothing: model.text.nothingToUndo, done: model.text.undone, count: model.text.undone) {
                (try await daemon.undoLatestAction(), { _ in chosen })
            }
        }
    }

    /// Does again what was undone last.
    func redo() {
        afterReplay { [self] in
            let selection = browser.chosen
            await replay(nothing: model.text.nothingToRedo, done: model.text.redone, count: model.text.redone) {
                (try await daemon.redoLatestAction(), { library in
                    let last = library.recentActivity.prefix(library.undoableCount)
                    return last.filter { selection.contains($0.originalPath) }.map(\.destinationPath)
                })
            }
        }
    }

    /// One at a time: someone who presses ⌘Z and ⇧⌘Z quickly keeps the same photos chosen.
    private func afterReplay(_ action: @escaping () async -> Void) {
        replaying = Task { [replaying] in
            await replaying?.value
            await action()
        }
    }

    /// Says what came back, and keeps the same photos chosen.
    private func replay(
        nothing: String, done: String, count: (Int) -> String,
        _ action: () async throws -> (ReplayedAction, (WatchedLibrary) -> [String])
    ) async {
        do {
            let (result, chosen) = try await action()
            switch result {
            case .nothing: show(nothing)
            case let .library(library):
                guard let library, library.lastError == nil else { return }
                let paths = chosen(library)
                if !paths.isEmpty { browser.selectWhenListed(Set(paths)) }
                show(done)
            case let .photos(result):
                if let failure = model.text.failure(of: result) { showError(failure) }
                if result.updatedCount > 0 { show(count(result.updatedCount)) }
                followPerson(in: result.updatedItems)
            }
        } catch {
            showFailure(error)
        }
    }

    /// Looks for a new version without a question: the sidebar and the menus say that there is one.
    func lookForUpdate() {
        guard UpdateCheck.isDue(after: lastUpdateLook) else { return }
        lastUpdateLook = .now
        Task {
            let check = UpdateCheck(folders: daemon.folders)
            // Nobody asked: a check that fails says nothing, and another one comes later.
            guard let release = try? await check.look(), release.version != check.skipped else { return }
            announce(release)
        }
    }

    func announce(_ release: UpdateCheck.Release?) {
        model.newRelease = release
        releaseNews.send(())
    }

    /// Verso already knows the version: nobody waits for GitHub.
    func showUpdate() { updates.show(model.newRelease) }

    func checkForUpdates() { updates.show() }

    /// The panel comes back when there is room for it.
    func windowDidEndLiveResize(_ notification: Notification) { showContent() }

    func windowWillClose(_ notification: Notification) {
        window?.saveFrame(usingName: Self.frameAutosaveName)
        tearDown()
        daemon.hideFromDockWhenIdle()
    }

    private func tearDown() {
        // What was said until now stays with its photo.
        Task { [daemon] in _ = await daemon.finishStory() }
        VoiceStoryController.shared.onTranscriptUpdate = nil

        stopObserving.forEach { $0() }
        stopObserving = []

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
        library = nil
        shownProblem = nil
        window = nil
        model = WindowModel()
        model.text = AppText(language: daemon.language)
        browser = PhotoBrowser(daemon: daemon)
        inspector = makeInspector()
        overview = makeOverview()
        organize = makeOrganize()
        toolbar = WindowToolbar(windowController: self)
    }
}
