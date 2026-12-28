import AppKit

/// The toolbar of the window. A person can customize it.
@MainActor
final class WindowToolbar: NSObject, NSToolbarDelegate, NSToolbarItemValidation {
    private enum Item {
        static let tabs = NSToolbarItem.Identifier("tabs")
        static let scan = NSToolbarItem.Identifier("scan")
        static let undo = NSToolbarItem.Identifier("undo")
        static let actions = NSToolbarItem.Identifier("actions")
        static let inspector = NSToolbarItem.Identifier("inspector")
    }

    private unowned let windowController: WebWindowController
    private let folderMenu: FolderMenu
    private var model: WindowModel { windowController.model }
    private var text: AppText { model.text }

    init(windowController: WebWindowController) {
        self.windowController = windowController
        folderMenu = FolderMenu(windowController: windowController)
    }

    /// A new toolbar in the current language. macOS keeps what the person customized.
    func make() -> NSToolbar {
        let toolbar = NSToolbar(identifier: "VersoMainToolbar")
        toolbar.delegate = self
        toolbar.displayMode = .iconOnly
        toolbar.allowsUserCustomization = true
        toolbar.autosavesConfiguration = true
        return toolbar
    }

    /// Shows the current state of the interface.
    func update(_ toolbar: NSToolbar?) {
        for item in toolbar?.items ?? [] {
            switch item.itemIdentifier {
            case Item.tabs:
                let group = item as? NSToolbarItemGroup
                group?.selectedIndex = WindowTab.allCases.firstIndex(of: model.activeTab) ?? 0
            case Item.inspector:
                item.toolTip = model.isInspectorVisible ? text.hideInspector : text.showInspector
            default:
                break
            }
        }
        toolbar?.validateVisibleItems()
    }

    // MARK: - NSToolbarDelegate

    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        [
            .toggleSidebar, .sidebarTrackingSeparator, Item.tabs, .flexibleSpace,
            Item.scan, Item.undo, Item.actions, Item.inspector,
        ]
    }

    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        toolbarDefaultItemIdentifiers(toolbar) + [.space]
    }

    func toolbar(
        _ toolbar: NSToolbar,
        itemForItemIdentifier identifier: NSToolbarItem.Identifier,
        willBeInsertedIntoToolbar flag: Bool
    ) -> NSToolbarItem? {
        switch identifier {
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
        case Item.scan:
            return button(identifier, text.scan, text.scanHint, "arrow.clockwise", #selector(scan))
        case Item.undo:
            return button(identifier, text.undo, text.undoLastAction, "arrow.uturn.backward", #selector(undo))
        case Item.actions:
            let item = NSMenuToolbarItem(itemIdentifier: identifier)
            item.label = text.folderActions
            item.toolTip = text.folderActionsHint
            item.image = NSImage(systemSymbolName: "ellipsis.circle", accessibilityDescription: text.folderActionsHint)
            item.menu.delegate = folderMenu
            return item
        case Item.inspector:
            let hint = model.isInspectorVisible ? text.hideInspector : text.showInspector
            return button(identifier, text.inspector, hint, "sidebar.trailing", #selector(toggleInspector))
        default:
            return nil
        }
    }

    private func button(
        _ identifier: NSToolbarItem.Identifier,
        _ label: String,
        _ hint: String,
        _ symbol: String,
        _ action: Selector
    ) -> NSToolbarItem {
        let item = NSToolbarItem(itemIdentifier: identifier)
        item.label = label
        item.paletteLabel = label
        item.toolTip = hint
        item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: label)
        item.isBordered = true
        item.target = self
        item.action = action
        return item
    }

    // MARK: - Actions

    func validateToolbarItem(_ item: NSToolbarItem) -> Bool {
        switch item.itemIdentifier {
        case Item.scan: model.selectedRule != nil
        case Item.undo: windowController.canUndo
        default: true
        }
    }

    @objc private func selectTab(_ group: NSToolbarItemGroup) {
        windowController.send(NativeMenuAction(.selectTab, value: WindowTab.allCases[group.selectedIndex].rawValue))
    }

    @objc private func scan() {
        guard let rule = model.selectedRule else { return }
        windowController.send(NativeMenuAction(.folderAction, ruleID: rule.ruleID, value: "scan"))
    }

    @objc private func undo() {
        windowController.send(NativeMenuAction(.undoLatestAction))
    }

    @objc private func toggleInspector() {
        windowController.send(NativeMenuAction(.toggleInspector))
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
