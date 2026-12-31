import AppKit
import VersoSystem

/// The menu bar. Each item sends a choice to the interface, or asks macOS or the shared core directly.
@MainActor
final class MainMenu: NSObject, NSMenuItemValidation {
    private let daemon: DaemonController
    private let windowController: WebWindowController
    private let settings: SettingsWindowController
    private let folderMenu: FolderMenu
    private let openWithMenu: OpenWithMenu
    private var text: AppText { AppText(language: daemon.language) }
    private var installedText: AppText?
    private var model: WindowModel { windowController.model }

    init(
        daemon: DaemonController,
        windowController: WebWindowController,
        settings: SettingsWindowController
    ) {
        self.daemon = daemon
        self.windowController = windowController
        self.settings = settings
        folderMenu = FolderMenu(windowController: windowController)
        openWithMenu = OpenWithMenu(windowController: windowController)
    }

    /// Builds the menus again when the language changed. The rest updates when a menu opens.
    func update() {
        guard installedText != text else { return }
        installedText = text
        let bar = NSMenu()
        for menu in [appMenu(), fileMenu(), editMenu(), viewMenu(), photoMenu(), actionsMenu(), windowMenu(), helpMenu()] {
            let item = NSMenuItem()
            item.submenu = menu
            bar.addItem(item)
        }
        NSApp.mainMenu = bar
    }

    // MARK: - Menus

    private func appMenu() -> NSMenu {
        let services = item(text.services, nil)
        services.submenu = NSMenu(title: text.services)
        NSApp.servicesMenu = services.submenu
        return menu("Verso", [
            item(text.about, #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
            .separator(),
            item(text.settings, #selector(openSettings), ",", target: self),
            item(text.checkForUpdates, #selector(checkForUpdates), target: self),
            .separator(),
            item(text.pauseWatching, #selector(toggleWatching), "p", [.command, .shift], target: self),
            item(text.showInMenuBar, #selector(toggleMenuBarIcon), target: self),
            .separator(),
            services,
            .separator(),
            item(text.hideApp, #selector(NSApplication.hide), "h"),
            item(text.hideOthers, #selector(NSApplication.hideOtherApplications), "h", [.command, .option]),
            item(text.showAll, #selector(NSApplication.unhideAllApplications)),
            .separator(),
            item(text.quit, #selector(NSApplication.terminate), "q"),
        ])
    }

    private func fileMenu() -> NSMenu {
        menu(text.file, [
            item(text.addFolder, #selector(addFolder), "o", target: self),
            item(text.newSubfolder, #selector(newSubfolder), "n", [.command, .shift], target: self),
            .separator(),
            item(text.closeWindow, #selector(NSWindow.performClose), "w"),
        ])
    }

    private func editMenu() -> NSMenu {
        menu(text.edit, [
            item(text.undo, #selector(undo), "z", target: self),
            item(text.redo, Selector(("redo:")), "z", [.command, .shift]),
            .separator(),
            item(text.cut, #selector(NSText.cut), "x"),
            item(text.copy, #selector(NSText.copy(_:)), "c"),
            item(text.paste, #selector(NSText.paste), "v"),
            item(text.selectAll, #selector(NSText.selectAll), "a"),
            .separator(),
            item(text.find, #selector(find), "f", target: self),
        ])
    }

    private func viewMenu() -> NSMenu {
        let tabs = WindowTab.allCases.enumerated().map { index, tab in
            let tabItem = item(tab.title(text), #selector(selectTab), "\(index + 1)", target: self)
            tabItem.representedObject = tab
            return tabItem
        }
        return menu(text.view, tabs + [
            .separator(),
            item(text.hideSidebar, #selector(toggleSidebar), "s", [.command, .control], target: self),
            item(text.hideInspector, #selector(toggleInspector), "i", [.command, .option], target: self),
            item(text.customizeToolbar, #selector(NSWindow.runToolbarCustomizationPalette)),
            .separator(),
            item(text.quickLook, #selector(quickLook), "y", target: self),
            .separator(),
            item(text.enterFullScreen, #selector(toggleFullScreen), "f", [.command, .control], target: self),
        ])
    }

    private func photoMenu() -> NSMenu {
        func photoItem(
            _ action: PhotoAction, _ key: String = "", _ modifiers: NSEvent.ModifierFlags = .command
        ) -> NSMenuItem {
            let photoItem = item(action.title(text), #selector(runPhotoAction), key, modifiers, target: self)
            photoItem.representedObject = action
            return photoItem
        }
        let openWith = item(text.openPhotosWith, nil)
        openWith.submenu = NSMenu(title: text.openPhotosWith)
        openWith.submenu?.delegate = openWithMenu
        return menu(text.photo, [
            photoItem(.open),
            openWith,
            photoItem(.addToAlbum),
            photoItem(.askFamily),
            .separator(),
            photoItem(.toggleFavorite),
            .separator(),
            photoItem(.rename),
            photoItem(.move, "m", [.command, .shift]),
            .separator(),
            photoItem(.rotateLeft, "r", [.command, .shift]),
            photoItem(.rotateRight, "r", [.command, .option]),
            photoItem(.crop, "k"),
            .separator(),
            photoItem(.trash, "\u{8}"),
        ])
    }

    private func actionsMenu() -> NSMenu {
        let menu = NSMenu(title: text.folder)
        menu.delegate = folderMenu
        return menu
    }

    private func windowMenu() -> NSMenu {
        let menu = menu(text.window, [
            item(text.minimize, #selector(NSWindow.performMiniaturize), "m"),
            item(text.zoom, #selector(NSWindow.performZoom)),
            .separator(),
            item("Verso", #selector(openWindow), "0", target: self),
            .separator(),
            item(text.bringAllToFront, #selector(NSApplication.arrangeInFront)),
        ])
        NSApp.windowsMenu = menu
        return menu
    }

    private func helpMenu() -> NSMenu {
        let menu = menu(text.help, [item(text.documentation, #selector(openDocumentation), target: self)])
        NSApp.helpMenu = menu
        return menu
    }

    private func menu(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
        let menu = NSMenu(title: title)
        menu.items = items
        return menu
    }

    private func item(
        _ title: String,
        _ action: Selector?,
        _ key: String = "",
        _ modifiers: NSEvent.ModifierFlags = .command,
        target: AnyObject? = nil
    ) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
        item.keyEquivalentModifierMask = modifiers
        item.target = target
        return item
    }

    // MARK: - State of the items

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        let isOpen = windowController.isWindowOpen
        switch item.action {
        case #selector(toggleWatching):
            item.title = daemon.folders.state.isGloballyPaused ? text.resumeWatching : text.pauseWatching
        case #selector(toggleMenuBarIcon):
            item.state = daemon.folders.state.showMenuBarExtra ? .on : .off
        case #selector(newSubfolder), #selector(find):
            return !daemon.folders.state.folders.isEmpty
        case #selector(undo):
            item.title = isEditingText ? text.undo : text.undoLastAction
            return isEditingText || windowController.canUndo
        case #selector(selectTab):
            item.state = isOpen && item.representedObject as? WindowTab == model.activeTab ? .on : .off
            return isOpen && model.selectedRule != nil
        case #selector(toggleSidebar):
            item.title = windowController.isSidebarVisible ? text.hideSidebar : text.showSidebar
            return isOpen
        case #selector(toggleInspector):
            item.title = model.isInspectorVisible ? text.hideInspector : text.showInspector
            return isOpen
        case #selector(toggleFullScreen):
            item.title = windowController.isFullScreen ? text.exitFullScreen : text.enterFullScreen
            return isOpen
        case #selector(quickLook):
            return isOpen
        case #selector(runPhotoAction):
            guard isOpen, !isEditingText, let action = item.representedObject as? PhotoAction else { return false }
            return model.canRun(action)
        default:
            break
        }
        return true
    }

    /// Text is undone by macOS. Elsewhere, the same item undoes the last rename or photo edit.
    private var isEditingText: Bool {
        model.isEditingText || (windowController.isWindowOpen && !windowController.isFrontmost)
    }

    // MARK: - Actions

    @objc private func openSettings() { settings.show() }
    @objc private func checkForUpdates() { windowController.send(NativeMenuAction(.checkForUpdates)) }
    @objc private func toggleWatching() { Task { await daemon.togglePause() } }
    @objc private func toggleMenuBarIcon() { Task { await daemon.toggleMenuBarExtra() } }
    @objc private func addFolder() { windowController.addFolder() }
    @objc private func newSubfolder() { windowController.send(NativeMenuAction(.newSubfolder)) }
    @objc private func find() { windowController.send(NativeMenuAction(.focusSubfolderSearch)) }
    @objc private func toggleSidebar() { windowController.toggleSidebar() }
    @objc private func toggleInspector() { windowController.send(NativeMenuAction(.toggleInspector)) }
    @objc private func quickLook() { windowController.send(NativeMenuAction(.quickLookSelected)) }
    @objc private func toggleFullScreen() { windowController.toggleFullScreen() }
    @objc private func openWindow() { windowController.showWindow() }

    @objc private func undo(_ sender: Any?) {
        if isEditingText {
            NSApp.sendAction(#selector(undo(_:)), to: nil, from: sender)
        } else if windowController.isWindowOpen {
            // The interface runs it, so the photos it shows are updated too.
            windowController.send(NativeMenuAction(.undoLatestAction))
        } else {
            Task { _ = try? await daemon.undoLatestAction() }
        }
    }

    @objc private func selectTab(_ sender: NSMenuItem) {
        guard let tab = sender.representedObject as? WindowTab else { return }
        windowController.send(NativeMenuAction(.selectTab, value: tab.rawValue))
    }

    @objc private func runPhotoAction(_ sender: NSMenuItem) {
        guard let action = sender.representedObject as? PhotoAction else { return }
        windowController.send(NativeMenuAction(.photoAction, value: action.rawValue))
    }

    @objc private func openDocumentation() {
        guard let url = URL(string: "https://github.com/coredium98/Verso") else { return }
        NSWorkspace.shared.open(url)
    }
}

extension PhotoAction {
    fileprivate func title(_ text: AppText) -> String {
        switch self {
        case .open: text.openPhoto
        case .addToAlbum: text.addPhotosToAlbum
        case .askFamily: text.askFamily
        case .toggleFavorite: text.toggleFavorite
        case .rename: text.renamePhoto
        case .move: text.movePhotos
        case .rotateLeft: text.rotateLeft
        case .rotateRight: text.rotateRight
        case .crop: text.cropPhoto
        case .trash: text.trashPhotos
        }
    }
}
