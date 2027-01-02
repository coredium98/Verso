import AppKit

/// What can be done with the chosen photos: the Photo menu, and the menu of a right click.
@MainActor
final class PhotoMenu: NSObject, NSMenuItemValidation {
    private unowned let windowController: MainWindowController
    private let openWith: OpenWithMenu
    private let albums: AlbumMenu
    /// macOS shows its services as long as this exists.
    private var sharing: NSSharingServicePicker?
    /// The menu bar exists before the window knows its language.
    private var text: AppText { AppText(language: windowController.daemon.language) }

    init(windowController: MainWindowController) {
        self.windowController = windowController
        openWith = OpenWithMenu(windowController: windowController)
        albums = AlbumMenu(windowController: windowController)
    }

    /// Every action, with its shortcut. The ones that do not apply are grey.
    func barItems() -> [NSMenuItem] {
        [
            item(.open), openWithItem(), item(.editElsewhere, "e"), item(.reveal),
            .separator(),
            addToAlbumItem(), item(.removeFromAlbum), item(.sendToApplePhotos), item(.export, "e", [.command, .shift]),
            .separator(),
            item(.askFamily), readAnswersItem(),
            .separator(),
            item(.toggleFavorite), item(.rename, "r", [.command, .control]), item(.move, "m", [.command, .shift]),
            .separator(),
            item(.rotateLeft, "r"), item(.rotateRight, "r", [.command, .option]),
            item(.crop, "k"), item(.restoreColors), item(.splitScan),
            .separator(),
            item(.tagFaces), item(.changePerson),
            .separator(),
            item(.trash, "\u{8}"),
        ]
    }

    /// Only what applies, without shortcuts.
    func contextMenu() -> NSMenu {
        let groups: [[PhotoAction]] = [
            [.open, .editElsewhere, .quickLook, .reveal],
            [.addToAlbum, .removeFromAlbum, .sendToApplePhotos, .askFamily, .export, .print],
            [.toggleFavorite, .rename, .move],
            [.rotateLeft, .rotateRight, .crop, .restoreColors, .splitScan],
            [.tagFaces, .changePerson],
            [.trash],
        ]
        let menu = NSMenu()
        for (index, group) in groups.enumerated() {
            var items = group.filter { windowController.canRun($0) }.map { $0 == .addToAlbum ? addToAlbumItem() : item($0) }
            if index == 0 { items.insert(openWithItem(), at: min(1, items.count)) }
            if index == 1, let share = shareItem() { items.insert(share, at: 0) }
            guard !items.isEmpty else { continue }
            if menu.numberOfItems > 0 { menu.addItem(.separator()) }
            items.forEach(menu.addItem)
        }
        return menu
    }

    private func shareItem() -> NSMenuItem? {
        let photos = windowController.browser.selectedPhotos.map { URL(fileURLWithPath: $0.filePath) }
        guard !photos.isEmpty else { return nil }
        let sharing = NSSharingServicePicker(items: photos)
        self.sharing = sharing
        let item = sharing.standardShareMenuItem
        // In the language of Verso, which can be another one than the language of macOS.
        item.title = text.share
        return item
    }

    private func addToAlbumItem() -> NSMenuItem {
        let item = NSMenuItem(title: text.addPhotosToAlbum, action: nil, keyEquivalent: "")
        item.submenu = NSMenu(title: text.addPhotosToAlbum)
        item.submenu?.delegate = albums
        return item
    }

    private func readAnswersItem() -> NSMenuItem {
        let item = NSMenuItem(title: text.readAnswers, action: #selector(readAnswers), keyEquivalent: "")
        item.target = self
        return item
    }

    @objc private func readAnswers() { windowController.readAnswers() }

    private func openWithItem() -> NSMenuItem {
        let item = NSMenuItem(title: text.openPhotosWith, action: nil, keyEquivalent: "")
        item.submenu = NSMenu(title: text.openPhotosWith)
        item.submenu?.delegate = openWith
        return item
    }

    private func item(
        _ action: PhotoAction, _ key: String = "", _ modifiers: NSEvent.ModifierFlags = .command
    ) -> NSMenuItem {
        let title = action == .editElsewhere ? windowController.editTitle : action.title(text)
        let item = NSMenuItem(title: title, action: #selector(run), keyEquivalent: key)
        item.keyEquivalentModifierMask = modifiers
        item.target = self
        item.representedObject = action
        return item
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        // The answers say which photos they are about.
        guard let action = item.representedObject as? PhotoAction else {
            return windowController.takesCommands && windowController.model.screen != .noFolder
        }
        if action == .open { item.title = windowController.browser.isLarge ? text.closePhoto : text.openPhoto }
        if action == .editElsewhere { item.title = windowController.editTitle }
        if action == .toggleFavorite {
            item.title = windowController.areFavorites ? text.removeFavorite : text.toggleFavorite
        }
        return windowController.canRun(action)
    }

    @objc private func run(_ sender: NSMenuItem) {
        guard let action = sender.representedObject as? PhotoAction else { return }
        windowController.run(action)
    }
}

/// The albums that can take the chosen photos.
@MainActor
final class AlbumMenu: NSObject, NSMenuDelegate, NSMenuItemValidation {
    /// A longer list is easier to read in its sheet, where it can be searched.
    private static let most = 12

    private unowned let windowController: MainWindowController

    init(windowController: MainWindowController) {
        self.windowController = windowController
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        let text = windowController.model.text
        let albums = windowController.model.albums.filter { $0.isSmart != true }
        menu.removeAllItems()
        menu.addItem(item(text.newAlbumWithSelection, #selector(makeAlbum)))
        if !albums.isEmpty { menu.addItem(.separator()) }
        for album in albums.prefix(Self.most) {
            let choice = item(album.name, #selector(add))
            choice.representedObject = album.ruleID
            menu.addItem(choice)
        }
        if albums.count > Self.most { menu.addItem(item(text.otherAlbum, #selector(chooseAlbum))) }
    }

    private func item(_ title: String, _ action: Selector) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
        item.target = self
        return item
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool { windowController.canRun(.addToAlbum) }

    @objc private func makeAlbum() { windowController.makeAlbum(withSelection: true) }
    @objc private func chooseAlbum() { windowController.run(.addToAlbum) }

    @objc private func add(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? String else { return }
        windowController.addSelection(toAlbum: id)
    }
}

extension PhotoAction {
    /// What people do most with a picture, in the toolbar and in the panel. The menus have the others.
    static let tools: [PhotoAction] = [.toggleFavorite, .rotateLeft, .crop, .tagFaces, .restoreColors]

    /// For the actions that can be a button.
    var symbol: Symbol? {
        switch self {
        case .toggleFavorite: .heart
        case .rotateLeft: .rotateLeft
        case .rotateRight: .rotateRight
        case .crop: .cropRotate
        case .tagFaces: .personCropSquare
        case .restoreColors: .wandAndStars
        case .splitScan: .squareSplit
        case .export: .squareAndArrowUpOnSquare
        case .trash: .trash
        default: nil
        }
    }

    /// What its button says when the pointer stays on it.
    func hint(_ text: AppText) -> String { self == .rotateLeft ? text.rotateHint : title(text) }

    func title(_ text: AppText) -> String {
        switch self {
        case .open: text.openPhoto
        case .editElsewhere: text.editInAnotherApp
        case .quickLook: text.quickLook
        case .reveal: text.revealInFinder
        case .addToAlbum: text.addPhotosToAlbum
        case .removeFromAlbum: text.removeFromAlbum
        case .sendToApplePhotos: text.sendToApplePhotos
        case .askFamily: text.askFamily
        case .export: text.exportPhotos
        case .print: text.printPhotos
        case .toggleFavorite: text.toggleFavorite
        case .rename: text.renamePhoto
        case .move: text.movePhotos
        case .rotateLeft: text.rotateLeft
        case .rotateRight: text.rotateRight
        case .crop: text.cropPhoto
        case .tagFaces: text.tagFaces
        case .changePerson: text.changePerson
        case .restoreColors: text.restoreColors
        case .splitScan: text.splitScan
        case .trash: text.trashPhotos
        }
    }
}

/// Which photos to show and in which order, in the toolbar and in the View menu.
@MainActor
final class PhotoOptionsMenu: NSObject, NSMenuDelegate {
    private unowned let windowController: MainWindowController
    private var browser: PhotoBrowser { windowController.browser }

    init(windowController: MainWindowController) {
        self.windowController = windowController
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        let text = windowController.model.text
        let isAvailable = windowController.model.showsPhotos && !browser.isLarge
        menu.removeAllItems()
        menu.autoenablesItems = false
        menu.addItem(.sectionHeader(title: text.filterPhotos))
        for filter in PhotoFilter.allCases {
            let item = item(filter.title(text), #selector(filterPhotos), filter, filter == browser.search.filter)
            item.badge = NSMenuItemBadge(count: browser.counts[filter])
            menu.addItem(item)
        }
        menu.addItem(.separator())
        menu.addItem(.sectionHeader(title: text.sortBy))
        for sort in PhotoSort.allCases {
            menu.addItem(item(sort.title(text), #selector(sortPhotos), sort, sort == browser.sort))
        }
        menu.addItem(.separator())
        menu.addItem(item(text.ascending, #selector(orderPhotos), false, !browser.isDescending))
        menu.addItem(item(text.descending, #selector(orderPhotos), true, browser.isDescending))
        menu.items.forEach { $0.isEnabled = isAvailable }
    }

    private func item(_ title: String, _ action: Selector, _ value: Any, _ isOn: Bool) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
        item.target = self
        item.representedObject = value
        item.state = isOn ? .on : .off
        return item
    }

    @objc private func filterPhotos(_ sender: NSMenuItem) {
        if let filter = sender.representedObject as? PhotoFilter { browser.filter(by: filter) }
    }

    @objc private func sortPhotos(_ sender: NSMenuItem) {
        guard let sort = sender.representedObject as? PhotoSort else { return }
        browser.sort(by: sort, isDescending: browser.isDescending)
    }

    @objc private func orderPhotos(_ sender: NSMenuItem) {
        guard let isDescending = sender.representedObject as? Bool else { return }
        browser.sort(by: browser.sort, isDescending: isDescending)
    }
}
