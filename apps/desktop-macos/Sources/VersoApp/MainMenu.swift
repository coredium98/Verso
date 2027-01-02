import AppKit
import VersoSystem

/// The menu bar. Each item sends a choice to the interface, or asks macOS or the shared core directly.
@MainActor
final class MainMenu: NSObject, NSMenuItemValidation {
    private let daemon: DaemonController
    private let windowController: MainWindowController
    private let settings: SettingsWindowController
    private let help: HelpWindowController
    private let folderMenu: FolderMenu
    private let photoOptions: PhotoOptionsMenu
    private var text: AppText { AppText(language: daemon.language) }
    private var installedText: AppText?
    private var model: WindowModel { windowController.model }

    init(
        daemon: DaemonController,
        windowController: MainWindowController,
        settings: SettingsWindowController
    ) {
        self.daemon = daemon
        self.windowController = windowController
        self.settings = settings
        help = HelpWindowController(daemon: daemon)
        folderMenu = FolderMenu(windowController: windowController)
        photoOptions = PhotoOptionsMenu(windowController: windowController)
        super.init()
        // The search field of the Help menu finds the pages too.
        NSApplication.shared.registerUserInterfaceItemSearchHandler(help)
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
            item(text.about, #selector(openAbout), target: self),
            .separator(),
            item(text.settings, #selector(openSettings), ",", target: self),
            item(text.checkForUpdates, #selector(checkForUpdates), target: self),
            .separator(),
            item(text.pauseWatching, #selector(toggleWatching), target: self),
            item(text.pauseAnalysis, #selector(toggleAnalysis), target: self),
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
            item(text.newAlbum, #selector(newAlbum), "n", target: self),
            item(text.newAlbumWithSelection, #selector(newAlbumWithSelection), "n", [.command, .control], target: self),
            item(text.newSmartAlbum, #selector(newSmartAlbum), "n", [.command, .option], target: self),
            .separator(),
            item(text.share, #selector(sharePhotos), target: self),
            item(text.backUp, #selector(backUp), target: self),
            .separator(),
            item(text.printPhotos, #selector(printPhotos), "p", target: self),
            .separator(),
            item(text.closeWindow, #selector(NSWindow.performClose), "w"),
        ])
    }

    private func editMenu() -> NSMenu {
        menu(text.edit, [
            item(text.undo, #selector(undo), "z", target: self),
            item(text.redo, #selector(redo), "z", [.command, .shift], target: self),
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
        let layouts = PhotoBrowser.Layout.allCases.map { layout in
            let layoutItem = item(layout.title(text), #selector(selectLayout), target: self)
            layoutItem.representedObject = layout
            return layoutItem
        }
        let options = item(text.filterAndSort, nil)
        options.submenu = NSMenu(title: text.filterAndSort)
        options.submenu?.delegate = photoOptions
        return menu(text.view, tabs + [.separator()] + layouts + [
            options,
            item(text.largerPictures, #selector(enlarge), "+", target: self),
            item(text.smallerPictures, #selector(reduce), "-", target: self),
            item(text.showFaceNames, #selector(toggleFaceNames), target: self),
            item(text.playSlideshow, #selector(toggleSlideshow), target: self),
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
        menu(text.photo, windowController.photoMenu.barItems())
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
        let menu = menu(text.help, [
            item(text.versoHelp, #selector(openHelp), "?", target: self),
            item(text.welcomeToVerso, #selector(welcome), target: self),
            item(text.whatsNew, #selector(showNews), target: self),
            .separator(),
            item(text.reportProblem, #selector(reportProblem), target: self),
        ])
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
        let isOpen = windowController.takesCommands
        switch item.action {
        case #selector(toggleWatching):
            item.title = daemon.folders.state.isGloballyPaused ? text.resumeWatching : text.pauseWatching
        case #selector(toggleAnalysis):
            item.title = daemon.photoIndex.progress.isPaused ? text.resumeAnalysis : text.pauseAnalysis
        case #selector(toggleMenuBarIcon):
            item.state = daemon.folders.state.showMenuBarExtra ? .on : .off
        case #selector(addFolder), #selector(welcome), #selector(showNews):
            return !windowController.hasSheet
        case #selector(newSubfolder):
            return isOpen && windowController.canCreateSubfolder
        case #selector(newAlbum):
            return isOpen && !model.folders.isEmpty
        case #selector(newAlbumWithSelection), #selector(sharePhotos):
            return isOpen && windowController.canRun(.addToAlbum)
        case #selector(newSmartAlbum):
            return isOpen && !model.folders.isEmpty && model.openItem?.isSmart == nil
        case #selector(backUp):
            return !windowController.hasSheet && !daemon.folders.state.folders.isEmpty
        case #selector(find):
            return isOpen && model.screen != .noFolder
        case #selector(undo):
            item.title = isEditingText ? text.undo : text.undo(windowController.steps.undo)
            return isEditingText || windowController.steps.undo != nil
        case #selector(redo):
            item.title = isEditingText ? text.redo : text.redo(windowController.steps.redo)
            return isEditingText || windowController.steps.redo != nil
        case #selector(printPhotos):
            return windowController.canRun(.print)
        case #selector(selectTab):
            item.state = isOpen && item.representedObject as? WindowTab == model.activeTab ? .on : .off
            return isOpen && model.selectedRule != nil
        case #selector(toggleSidebar):
            item.title = windowController.isSidebarVisible ? text.hideSidebar : text.showSidebar
            return isOpen
        case #selector(toggleInspector):
            item.title = model.isInspectorVisible ? text.hideInspector : text.showInspector
            return isOpen && model.hasInspector
        case #selector(toggleFullScreen):
            item.title = windowController.isFullScreen ? text.exitFullScreen : text.enterFullScreen
            return isOpen
        case #selector(quickLook):
            return isOpen && windowController.canQuickLook
        case #selector(selectLayout):
            let isShown = item.representedObject as? PhotoBrowser.Layout == windowController.browser.layout
            item.state = isOpen && model.showsPhotos && isShown ? .on : .off
            return isOpen && model.showsPhotos && !windowController.browser.isLarge
        case #selector(enlarge), #selector(reduce):
            return isOpen && windowController.canResizePictures
        case #selector(toggleFaceNames):
            item.state = windowController.largePhoto?.showsFaceNames == true ? .on : .off
            return isOpen && model.showsPhotos
        case #selector(toggleSlideshow):
            item.title = windowController.largePhoto?.state.isPlaying == true ? text.stopSlideshow : text.playSlideshow
            return isOpen && model.showsPhotos && windowController.browser.hasManyPictures
        default:
            break
        }
        return true
    }

    /// Text is undone by macOS. Elsewhere, the same item undoes the last action.
    private var isEditingText: Bool {
        windowController.isEditingText || (windowController.isWindowOpen && !windowController.isFrontmost)
    }

    // MARK: - Actions

    /// With the logo of the Dock. Without it, macOS shows the one of the file of the app.
    @objc private func openAbout() {
        NSApp.orderFrontStandardAboutPanel(options: [.applicationIcon: NSApp.applicationIconImage as Any])
    }

    @objc private func openSettings() { settings.show() }
    @objc private func checkForUpdates() { windowController.checkForUpdates() }
    @objc private func toggleWatching() { Task { await daemon.togglePause() } }
    @objc private func toggleAnalysis() {
        _ = daemon.photoIndex.setPaused(!daemon.photoIndex.progress.isPaused)
    }
    @objc private func newAlbum() { windowController.makeAlbum(withSelection: false) }
    @objc private func newAlbumWithSelection() { windowController.makeAlbum(withSelection: true) }
    @objc private func newSmartAlbum() { windowController.makeSmartAlbum() }
    @objc private func backUp() { settings.backUp() }

    @objc private func sharePhotos() { windowController.sharePhotos() }

    @objc private func toggleMenuBarIcon() { Task { await daemon.toggleMenuBarExtra() } }
    @objc private func addFolder() { windowController.addFolder() }
    @objc private func newSubfolder() { windowController.askForSubfolder() }
    @objc private func find() { windowController.find() }
    @objc private func toggleSidebar() { windowController.toggleSidebar() }
    @objc private func toggleInspector() { windowController.toggleInspector() }
    @objc private func quickLook() { windowController.quickLook() }
    @objc private func enlarge() { windowController.resizePictures(larger: true) }
    @objc private func reduce() { windowController.resizePictures(larger: false) }
    @objc private func toggleFaceNames() { windowController.largePhoto?.showsFaceNames.toggle() }
    @objc private func toggleSlideshow() { windowController.toggleSlideshow() }
    @objc private func toggleFullScreen() { windowController.toggleFullScreen() }
    @objc private func openWindow() { windowController.showWindow() }

    @objc private func undo(_ sender: Any?) {
        if isEditingText {
            NSApp.sendAction(#selector(undo(_:)), to: nil, from: sender)
        } else if windowController.isWindowOpen {
            windowController.undo()
        } else {
            Task { _ = try? await daemon.undoLatestAction() }
        }
    }

    @objc private func redo(_ sender: Any?) {
        if isEditingText {
            NSApp.sendAction(#selector(redo(_:)), to: nil, from: sender)
        } else if windowController.isWindowOpen {
            windowController.redo()
        } else {
            Task { _ = try? await daemon.redoLatestAction() }
        }
    }

    @objc private func selectTab(_ sender: NSMenuItem) {
        guard let tab = sender.representedObject as? WindowTab else { return }
        windowController.selectTab(tab)
    }

    @objc private func selectLayout(_ sender: NSMenuItem) {
        guard let layout = sender.representedObject as? PhotoBrowser.Layout else { return }
        windowController.browser.show(as: layout)
    }

    @objc private func openHelp() { help.show() }
    @objc private func welcome() { introduce(.welcome) }
    @objc private func showNews() { introduce(.news) }

    private func introduce(_ kind: Introduction.Kind) {
        windowController.showWindow()
        windowController.introduce(kind)
    }

    @objc private func printPhotos() { windowController.run(.print) }

    @objc private func reportProblem() {
        guard let url = URL(string: "https://github.com/coredium98/Verso/issues") else { return }
        NSWorkspace.shared.open(url)
    }
}
