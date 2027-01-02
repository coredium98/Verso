import AppKit

/// The toolbars of the window: the one of the folders, and the one of a photo that is open in large.
/// A person can customize both.
@MainActor
final class WindowToolbar: NSObject, NSToolbarDelegate, NSToolbarItemValidation, NSSharingServicePickerToolbarItemDelegate {
    private enum Item {
        static let back = NSToolbarItem.Identifier("back")
        static let tabs = NSToolbarItem.Identifier("tabs")
        static let layout = NSToolbarItem.Identifier("layout")
        static let options = NSToolbarItem.Identifier("options")
        static let search = NSToolbarItem.Identifier("search")
        static let scan = NSToolbarItem.Identifier("scan")
        static let undo = NSToolbarItem.Identifier("undo")
        static let actions = NSToolbarItem.Identifier("actions")
        static let inspector = NSToolbarItem.Identifier("inspector")
        static let share = NSToolbarItem.Identifier("share")
        static let edit = NSToolbarItem.Identifier("edit")

        static func photo(_ action: PhotoAction) -> NSToolbarItem.Identifier { .init("photo.\(action.rawValue)") }
        static func action(of identifier: NSToolbarItem.Identifier) -> PhotoAction? {
            identifier == edit ? .editElsewhere : PhotoAction.allCases.first { photo($0) == identifier }
        }
    }

    private static let photoToolbar = "VersoPhotoToolbar"

    private unowned let windowController: MainWindowController
    private let folderMenu: FolderMenu
    private let photoOptions: PhotoOptionsMenu
    private let photoSearch: PhotoSearchField
    private var folderBar: NSToolbar?
    private var photoBar: NSToolbar?
    private var browser: PhotoBrowser { windowController.browser }
    private var model: WindowModel { windowController.model }
    private var text: AppText { model.text }

    init(windowController: MainWindowController) {
        self.windowController = windowController
        folderMenu = FolderMenu(windowController: windowController)
        photoOptions = PhotoOptionsMenu(windowController: windowController)
        photoSearch = PhotoSearchField(windowController: windowController)
    }

    func beginSearch() { photoSearch.begin() }

    /// New toolbars in the current language. macOS keeps what the person customized.
    func renew(in window: NSWindow?) {
        folderBar = make("VersoWindowToolbar")
        photoBar = make(Self.photoToolbar)
        update(window)
    }

    private func make(_ identifier: String) -> NSToolbar {
        let toolbar = NSToolbar(identifier: identifier)
        toolbar.delegate = self
        toolbar.displayMode = .iconOnly
        toolbar.allowsUserCustomization = true
        toolbar.autosavesConfiguration = true
        return toolbar
    }

    /// Shows the current state of the interface.
    func update(_ window: NSWindow?) {
        let toolbar = model.showsPhotos && browser.isLarge ? photoBar : folderBar
        if let window, window.toolbar !== toolbar { window.toolbar = toolbar }
        // The toolbar that a person customized with an earlier version does not have it.
        if let toolbar, toolbar === folderBar, !toolbar.items.contains(where: { $0.itemIdentifier == Item.back }), windowController.canGoBack {
            let separator = toolbar.items.firstIndex { $0.itemIdentifier == .sidebarTrackingSeparator }
            toolbar.insertItem(withItemIdentifier: Item.back, at: separator.map { $0 + 1 } ?? 0)
        }
        for item in toolbar?.items ?? [] {
            switch item.itemIdentifier {
            case Item.back:
                if #available(macOS 15, *) { item.isHidden = !windowController.canGoBack }
                (item.label, item.toolTip) = (backTitle, backTitle)
            case Item.tabs:
                if #available(macOS 15, *) { item.isHidden = model.isEmpty }
                let group = item as? NSToolbarItemGroup
                group?.selectedIndex = WindowTab.allCases.firstIndex(of: model.activeTab) ?? 0
            case Item.actions:
                if #available(macOS 15, *) { item.isHidden = model.isEmpty }
            case Item.inspector:
                if #available(macOS 15, *) { item.isHidden = model.isEmpty }
                item.toolTip = model.isInspectorVisible ? text.hideInspector : text.showInspector
            case Item.search:
                if #available(macOS 15, *) { item.isHidden = !canSearch }
            case Item.layout, Item.options:
                if #available(macOS 15, *) { item.isHidden = !canArrangePhotos }
                let group = item as? NSToolbarItemGroup
                group?.selectedIndex = PhotoBrowser.Layout.allCases.firstIndex(of: browser.layout) ?? 0
            case Item.photo(.toggleFavorite):
                let isOn = windowController.areFavorites
                item.toolTip = isOn ? text.removeFavorite : text.toggleFavorite
                item.image = (isOn ? Symbol.heartFill : .heart).image(item.toolTip)
            case Item.edit:
                item.toolTip = windowController.editTitle
            default:
                break
            }
        }
        photoSearch.update()
        toolbar?.validateVisibleItems()
    }

    private var canArrangePhotos: Bool { model.showsPhotos && !browser.isLarge }
    private var canSearch: Bool { model.screen != .noFolder && !browser.isLarge }
    private var backTitle: String {
        if browser.isLarge || model.openPart == nil { return text.closePhoto }
        return model.activeTab == .organize ? text.backToOrganization : text.backToOverview
    }

    // MARK: - NSToolbarDelegate

    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        if toolbar.identifier == Self.photoToolbar {
            return [.toggleSidebar, .sidebarTrackingSeparator, Item.back, .flexibleSpace]
                + PhotoAction.tools.map(Item.photo)
                + [.space, Item.share, .space, Item.edit, .space, Item.inspector]
        }
        return [
            .toggleSidebar, .sidebarTrackingSeparator, Item.back, Item.tabs, .flexibleSpace,
            Item.layout, Item.options, Item.actions, Item.search, Item.inspector,
        ]
    }

    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        let more = toolbar.identifier == Self.photoToolbar
            ? [PhotoAction.rotateRight, .splitScan, .export, .trash].map(Item.photo) + [Item.undo]
            : [Item.scan, Item.undo, .space]
        return toolbarDefaultItemIdentifiers(toolbar) + more
    }

    func toolbar(
        _ toolbar: NSToolbar,
        itemForItemIdentifier identifier: NSToolbarItem.Identifier,
        willBeInsertedIntoToolbar flag: Bool
    ) -> NSToolbarItem? {
        switch identifier {
        case Item.back:
            let item = button(identifier, backTitle, backTitle, .chevronLeft, #selector(goBack))
            item.isNavigational = true
            return item
        case Item.tabs:
            let group = NSToolbarItemGroup(
                itemIdentifier: identifier,
                titles: WindowTab.allCases.map { $0.title(text) },
                selectionMode: .selectOne,
                labels: WindowTab.allCases.map { $0.title(text) },
                target: self,
                action: #selector(selectTab)
            )
            group.label = text.sections
            group.selectedIndex = WindowTab.allCases.firstIndex(of: model.activeTab) ?? 0
            return group
        case Item.layout:
            let layouts = PhotoBrowser.Layout.allCases
            let group = NSToolbarItemGroup(
                itemIdentifier: identifier,
                images: layouts.compactMap {
                    $0.symbol.image($0.title(text))
                },
                selectionMode: .selectOne,
                labels: layouts.map { $0.title(text) },
                target: self,
                action: #selector(selectLayout)
            )
            group.label = text.layout
            // The search field keeps its place when the window is narrow.
            group.visibilityPriority = .low
            group.selectedIndex = layouts.firstIndex(of: browser.layout) ?? 0
            return group
        case Item.options:
            let item = NSMenuToolbarItem(itemIdentifier: identifier)
            item.label = text.filterAndSort
            item.toolTip = text.filterAndSort
            item.image = Symbol.lineHorizontalDecrease.image(text.filterAndSort)
            item.menu.delegate = photoOptions
            item.visibilityPriority = .low
            return item
        case Item.search:
            return photoSearch.makeItem(identifier, text: text)
        case Item.scan:
            return button(identifier, text.scan, text.scanHint, .arrowClockwise, #selector(scan))
        case Item.undo:
            return button(identifier, text.undo, text.undo(nil), .arrowUturnBackward, #selector(undo))
        case Item.actions:
            let item = NSMenuToolbarItem(itemIdentifier: identifier)
            item.label = text.folderActions
            item.toolTip = text.folderActionsHint
            item.image = Symbol.ellipsis.image(text.folderActionsHint)
            item.showsIndicator = false
            item.menu.delegate = folderMenu
            return item
        case Item.inspector:
            let hint = model.isInspectorVisible ? text.hideInspector : text.showInspector
            return button(identifier, text.inspector, hint, .sidebarTrailing, #selector(toggleInspector))
        case Item.share:
            let item = NSSharingServicePickerToolbarItem(itemIdentifier: identifier)
            item.label = text.share
            item.toolTip = text.share
            item.delegate = self
            return item
        case Item.edit:
            let item = NSToolbarItem(itemIdentifier: identifier)
            item.label = text.editPhoto
            item.title = text.editPhoto
            item.toolTip = windowController.editTitle
            item.isBordered = true
            item.target = self
            item.action = #selector(runPhotoAction)
            return item
        default:
            guard let action = Item.action(of: identifier), let symbol = action.symbol else { return nil }
            return button(identifier, action.title(text), action.hint(text), symbol, #selector(runPhotoAction))
        }
    }

    private func button(
        _ identifier: NSToolbarItem.Identifier,
        _ label: String,
        _ hint: String,
        _ symbol: Symbol,
        _ action: Selector
    ) -> NSToolbarItem {
        let item = NSToolbarItem(itemIdentifier: identifier)
        item.label = label
        item.paletteLabel = label
        item.toolTip = hint
        item.image = symbol.image(label)
        item.isBordered = true
        item.target = self
        item.action = action
        return item
    }

    // MARK: - Actions

    func validateToolbarItem(_ item: NSToolbarItem) -> Bool {
        if let action = Item.action(of: item.itemIdentifier) { return windowController.canPress(action) }
        return switch item.itemIdentifier {
        case Item.scan: model.selectedRule != nil
        case Item.undo: canUndo(item)
        case Item.back: windowController.canGoBack
        case Item.layout, Item.options: canArrangePhotos
        case Item.search: canSearch
        case Item.inspector: model.hasInspector
        case Item.tabs, Item.actions: !model.isEmpty
        default: true
        }
    }

    /// Its help tag says what would be undone.
    private func canUndo(_ item: NSToolbarItem) -> Bool {
        let step = windowController.steps.undo
        item.toolTip = text.undo(step)
        return step != nil
    }

    func items(for pickerToolbarItem: NSSharingServicePickerToolbarItem) -> [Any] {
        browser.selectedPhotos.map { URL(fileURLWithPath: $0.filePath) }
    }

    @objc private func runPhotoAction(_ item: NSToolbarItem) {
        if let action = Item.action(of: item.itemIdentifier) { windowController.press(action) }
    }

    @objc private func goBack() { windowController.goBack() }

    @objc private func selectTab(_ group: NSToolbarItemGroup) {
        windowController.selectTab(WindowTab.allCases[group.selectedIndex])
    }

    @objc private func selectLayout(_ group: NSToolbarItemGroup) {
        browser.show(as: PhotoBrowser.Layout.allCases[group.selectedIndex])
    }

    @objc private func scan() {
        guard let rule = model.selectedRule else { return }
        windowController.run(.scan, on: rule)
    }

    @objc private func undo() { windowController.undo() }

    @objc private func toggleInspector() {
        windowController.toggleInspector()
    }
}

extension PhotoBrowser.Layout {
    var symbol: Symbol {
        switch self {
        case .grid: .squareGrid
        case .list: .listBullet
        }
    }

    func title(_ text: AppText) -> String {
        switch self {
        case .grid: text.asGrid
        case .list: text.asList
        }
    }
}

extension WindowTab {
    func title(_ text: AppText) -> String {
        switch self {
        case .overview: text.overview
        case .studio: text.photos
        case .organize: text.organization
        }
    }
}
