import AppKit
import SwiftUI
import VersoMetadata
import VersoSystem

/// The Photos screen: the grid or the list, with what is searched above and what is shown below.
@MainActor
final class PhotosViewController: NSViewController, PhotoGestures {
    private unowned let windowController: MainWindowController
    private let browser: PhotoBrowser
    let grid: PhotoGrid
    let list: PhotoList
    let large: LargePhotoController
    /// The grid or the list.
    private let photos = NSView()
    private var stopObserving: @MainActor () -> Void = {}
    private var searchBar: NSView?
    private var belowToolbar: NSLayoutConstraint?
    private var belowSearch: NSLayoutConstraint?
    private var zoomedSize: Double?

    init(windowController: MainWindowController, browser: PhotoBrowser) {
        self.windowController = windowController
        self.browser = browser
        let text = { [unowned windowController] in windowController.model.text }
        grid = PhotoGrid(browser: browser, text: text)
        list = PhotoList(browser: browser, text: text)
        large = LargePhotoController(browser: browser, model: windowController.model)
        super.init(nibName: nil, bundle: nil)
        large.stage.gestures = self
        grid.collection.gestures = self
        list.table.gestures = self
        stopObserving = browser.changes.add { [weak self] in self?.follow($0) }.cancel
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Made in code") }

    func close() {
        stopObserving()
        large.close()
    }

    override func loadView() {
        let model = windowController.model
        let root = FolderDropView()
        root.onFoldersDropped = { [weak self] in self?.windowController.addFolders($0) }

        addChild(large)
        let search = NSHostingView(rootView: PhotoSearchBar(
            browser: browser, model: model,
            save: { [weak self] in self?.askSearchName() },
            correctPerson: { [weak self] in self?.windowController.correctPerson() },
            years: { [windowController] in windowController.makePersonYears($0) }
        ).readable())
        let status = NSHostingView(rootView: PhotoStatusBar(browser: browser, model: model, large: large.state).readable())
        let empty = NSHostingView(rootView: NoPhotos(browser: browser, model: model) { [weak self] in
            self?.windowController.grantAccess()
        }.readable())
        for view in [photos, large.view, empty, search, status] {
            view.translatesAutoresizingMaskIntoConstraints = false
            root.addSubview(view)
        }
        for scroll in [grid.scrollView, list.scrollView] {
            scroll.translatesAutoresizingMaskIntoConstraints = false
            photos.addSubview(scroll)
            NSLayoutConstraint.activate([
                scroll.topAnchor.constraint(equalTo: photos.topAnchor),
                scroll.bottomAnchor.constraint(equalTo: photos.bottomAnchor),
                scroll.leadingAnchor.constraint(equalTo: photos.leadingAnchor),
                scroll.trailingAnchor.constraint(equalTo: photos.trailingAnchor),
            ])
        }
        // Without a search, the photos also scroll under the toolbar.
        let belowToolbar = photos.topAnchor.constraint(equalTo: root.topAnchor)
        let belowSearch = photos.topAnchor.constraint(equalTo: search.bottomAnchor)
        let area = root.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            search.topAnchor.constraint(equalTo: area.topAnchor),
            search.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            search.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            photos.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            photos.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            photos.bottomAnchor.constraint(equalTo: status.topAnchor),
            large.view.topAnchor.constraint(equalTo: area.topAnchor),
            large.view.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            large.view.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            large.view.bottomAnchor.constraint(equalTo: status.topAnchor),
            status.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            status.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            status.bottomAnchor.constraint(equalTo: root.bottomAnchor),
            empty.topAnchor.constraint(equalTo: area.topAnchor),
            empty.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            empty.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            empty.bottomAnchor.constraint(equalTo: status.topAnchor),
        ])
        self.belowToolbar = belowToolbar
        self.belowSearch = belowSearch
        searchBar = search
        view = root
        showOptions()
        showPhotos()
        showLarge()
    }

    // MARK: - State

    private var isGrid: Bool { browser.layout == .grid }
    /// Where the keys go.
    var photosView: NSView { browser.isLarge ? large.stage : isGrid ? grid.collection : list.table }

    private func follow(_ change: PhotoBrowser.Change) {
        guard isViewLoaded else { return }
        switch change {
        case .photos:
            showPhotos()
            large.update()
        case .details:
            isGrid ? grid.showDetails() : list.showDetails()
            large.update()
        case let .selection(reveals):
            isGrid ? grid.showSelection(reveals: reveals) : list.showSelection(reveals: reveals)
            QuickLookController.shared.follow(browser.selectedPhotos.map(\.filePath))
            large.update()
        case .options: showOptions()
        case .large:
            // A person who writes in the panel goes on.
            let isFree = !(view.window?.firstResponder is NSText)
            showLarge()
            if isFree { view.window?.makeFirstResponder(photosView) }
        }
    }

    /// The texts have another size or another language.
    func showTexts() {
        guard isViewLoaded else { return }
        showOptions()
        showPhotos()
        large.update()
    }

    private func showLarge() {
        large.view.isHidden = !browser.isLarge
        photos.isHidden = browser.isLarge
        showOptions()
        large.update()
    }

    private func showPhotos() {
        isGrid ? grid.showPhotos() : list.showPhotos()
        let isEmpty = browser.sections.isEmpty
        grid.scrollView.isHidden = !isGrid || isEmpty
        list.scrollView.isHidden = isGrid || isEmpty
    }

    func showOptions() {
        let hasBar = browser.search.isActive || browser.isOtherSearch || windowController.model.openPerson != nil
        let isSearching = hasBar && !browser.isLarge
        searchBar?.isHidden = !isSearching
        belowSearch?.isActive = false
        belowToolbar?.isActive = false
        (isSearching ? belowSearch : belowToolbar)?.isActive = true
        list.showOptions()
        let wasGrid = !grid.scrollView.isHidden
        if wasGrid != isGrid {
            let hadKeys = view.window?.firstResponder === (wasGrid ? grid.collection : list.table)
            showPhotos()
            if hadKeys { view.window?.makeFirstResponder(photosView) }
        } else if isGrid {
            grid.resize()
        }
    }

    // MARK: - PhotoGestures

    var hasSelection: Bool { !browser.selection.isEmpty }

    func openLarge() { windowController.run(.open) }
    func selectAllPhotos() { browser.selectAll() }

    func copyPhotos() {
        guard hasSelection else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.writeObjects(browser.selectedPhotos.map { URL(fileURLWithPath: $0.filePath) as NSURL })
    }

    func zoom(by factor: Double) { browser.resizeTiles(to: browser.tileSize * factor) }

    func menu(for event: NSEvent) -> NSMenu? {
        if browser.isLarge { return windowController.photoMenu.contextMenu() }
        guard let path = isGrid ? grid.path(at: event) : list.path(at: event) else { return nil }
        view.window?.makeFirstResponder(photosView)
        if !browser.selection.contains(path) { browser.select([path], reveals: true) }
        return windowController.photoMenu.contextMenu()
    }

    func handle(_ event: NSEvent) -> Bool {
        let modifiers = event.modifierFlags.intersection([.command, .option, .control, .shift])
        guard modifiers.isEmpty, hasSelection, let key = event.charactersIgnoringModifiers else { return false }
        if browser.isLarge, large.handle(event) { return true }
        switch key {
        case " ", "\r", "\u{3}":
            openLarge()
        case "\u{1b}":
            browser.select([], reveals: true)
        case "\u{7f}", "\u{f728}":
            // Like in Apple Photos: in an album, this key never touches the files.
            guard browser.canRemoveFromAlbum else { return false }
            windowController.run(.removeFromAlbum)
        case ".":
            windowController.run(.toggleFavorite)
        case "0", "1", "2", "3", "4", "5":
            windowController.inspector.rate(Int(key) ?? 0)
        default:
            return false
        }
        return true
    }

    // MARK: - Quick Look

    func quickLook() {
        QuickLookController.shared.toggle(
            browser.selectedPhotos.map(\.filePath),
            keys: photosView
        ) { [weak self] path in
            guard let self else { return nil }
            if browser.isLarge { return large.stage.screenFrame }
            return isGrid ? grid.screenFrame(of: path) : list.screenFrame(of: path)
        }
    }

    // MARK: - Search

    /// Where a photo is in the view that shows the photos.
    func frame(of path: String, in view: NSView) -> NSRect? {
        guard isGrid, !browser.isLarge, let window = view.window, let frame = grid.screenFrame(of: path) else { return nil }
        return view.convert(window.convertFromScreen(frame), from: nil)
    }

    func askSearchName() {
        let text = windowController.model.text
        windowController.ask(NameQuestion(
            title: text.saveSearchTitle, label: text.albumName, note: text.saveSearchNote, confirm: text.createAlbum
        )) { [browser] name in Task { await browser.saveSearch(as: name) } }
    }
}

/// Folders dropped anywhere on the photos are watched.
private final class FolderDropView: NSView {
    var onFoldersDropped: ([URL]) -> Void = { _ in }

    override init(frame: NSRect) {
        super.init(frame: frame)
        registerForDraggedTypes([.fileURL])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Made in code") }

    private func folders(_ drag: any NSDraggingInfo) -> [URL] {
        let urls = drag.draggingPasteboard.readObjects(forClasses: [NSURL.self]) as? [URL] ?? []
        return urls.filter(\.isFolder)
    }

    override func draggingEntered(_ drag: any NSDraggingInfo) -> NSDragOperation {
        folders(drag).isEmpty ? [] : .copy
    }

    override func performDragOperation(_ drag: any NSDraggingInfo) -> Bool {
        let folders = folders(drag)
        guard !folders.isEmpty else { return false }
        onFoldersDropped(folders)
        return true
    }
}
