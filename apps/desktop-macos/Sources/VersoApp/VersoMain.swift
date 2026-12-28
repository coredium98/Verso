import AppKit
import Foundation

@MainActor
final class VersoAppDelegate: NSObject, NSApplicationDelegate, NSMenuItemValidation {
    private var daemon: DaemonController!
    private var windowController: WebWindowController!
    private var menuBarController: MenuBarController!
    private var observerToken: UUID?
    private var lastMenuSignature: (String, Bool, Bool)?

    func applicationDidFinishLaunching(_ notification: Notification) {
        Self.removeOldMetadataCache()
        daemon = DaemonController()
        windowController = WebWindowController(daemon: daemon)
        menuBarController = MenuBarController(daemon: daemon, windowController: windowController)

        rebuildMainMenuBarIfNeeded()

        observerToken = daemon.addStateChangeObserver { [weak self] in
            self?.rebuildMainMenuBarIfNeeded()
        }

        let launchedSilently = CommandLine.arguments.contains("--background")
        if !launchedSilently {
            windowController.showWindow()
        } else if daemon.showMenuBarExtra {
            NSApp.setActivationPolicy(.accessory)
        } else {
            windowController.showWindow()
        }
    }

    /// Earlier versions kept the metadata of the photos in this file. It is now in the photo index.
    private static func removeOldMetadataCache() {
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
        guard let file = caches?.appendingPathComponent(
            "io.github.coredium98.Verso/metadata-cache-v1.json"
        ) else { return }
        try? FileManager.default.removeItem(at: file)
    }

    func applicationWillTerminate(_ notification: Notification) {
        daemon.shutdown()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            windowController.showWindow()
        }
        return true
    }

    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        menuBarController.buildStatusOrDockMenu(includeQuit: false)
    }

    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        switch menuItem.action {
        case #selector(handleMenuScanActiveFolder),
             #selector(handleMenuRevealActiveFolder),
             #selector(handleMenuFocusSearch),
             #selector(handleMenuNewSubfolder):
            return !daemon.rules.isEmpty
        case #selector(handleMenuUndoLatestAction):
            return daemon.hasUndoableActivity
        case #selector(handleMenuQuickLook):
            return windowController.isWindowOpen
        default:
            return true
        }
    }

    // MARK: - Apple HIG Standard Menu Bar (Verso, File, Edit, View, Window, Help)

    private func rebuildMainMenuBarIfNeeded() {
        let current = (daemon.uiLanguage, daemon.isGloballyPaused, daemon.showMenuBarExtra)
        if let previous = lastMenuSignature, previous == current {
            return
        }
        lastMenuSignature = current
        rebuildMainMenuBar()
    }

    private func rebuildMainMenuBar() {
        let isEN = daemon.uiLanguage == "en"
        let mainMenu = NSMenu()

        // 1. App Menu ("Verso")
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu(title: "Verso")

        let aboutItem = NSMenuItem(
            title: isEN ? "About Verso" : "À propos de Verso",
            action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)),
            keyEquivalent: ""
        )
        appMenu.addItem(aboutItem)
        appMenu.addItem(.separator())

        let pauseTitle = daemon.isGloballyPaused
            ? (isEN ? "Resume Watching" : "Reprendre la surveillance")
            : (isEN ? "Pause All Watching" : "Suspendre la surveillance")
        let pauseItem = NSMenuItem(title: pauseTitle, action: #selector(handleMenuTogglePause), keyEquivalent: "P")
        pauseItem.keyEquivalentModifierMask = [.command, .shift]
        pauseItem.target = self
        appMenu.addItem(pauseItem)

        let menuExtraItem = NSMenuItem(
            title: isEN ? "Show Icon in Menu Bar" : "Afficher dans la barre des menus",
            action: #selector(handleMenuToggleMenuBarExtra),
            keyEquivalent: ""
        )
        menuExtraItem.state = daemon.showMenuBarExtra ? .on : .off
        menuExtraItem.target = self
        appMenu.addItem(menuExtraItem)

        appMenu.addItem(.separator())
        let servicesItem = NSMenuItem(title: isEN ? "Services" : "Services", action: nil, keyEquivalent: "")
        let servicesMenu = NSMenu(title: "Services")
        servicesItem.submenu = servicesMenu
        NSApp.servicesMenu = servicesMenu
        appMenu.addItem(servicesItem)
        appMenu.addItem(.separator())

        appMenu.addItem(
            withTitle: isEN ? "Hide Verso" : "Masquer Verso",
            action: #selector(NSApplication.hide(_:)),
            keyEquivalent: "h"
        )
        let hideOthers = NSMenuItem(
            title: isEN ? "Hide Others" : "Masquer les autres",
            action: #selector(NSApplication.hideOtherApplications(_:)),
            keyEquivalent: "h"
        )
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(hideOthers)
        appMenu.addItem(
            withTitle: isEN ? "Show All" : "Tout afficher",
            action: #selector(NSApplication.unhideAllApplications(_:)),
            keyEquivalent: ""
        )
        appMenu.addItem(.separator())
        appMenu.addItem(
            withTitle: isEN ? "Quit Verso" : "Quitter Verso",
            action: #selector(NSApplication.terminate(_:)),
            keyEquivalent: "q"
        )
        appMenuItem.submenu = appMenu

        // 2. File Menu
        let fileMenuItem = NSMenuItem()
        mainMenu.addItem(fileMenuItem)
        let fileMenu = NSMenu(title: isEN ? "File" : "Fichier")

        let addFolderItem = NSMenuItem(
            title: isEN ? "Add Watched Folder…" : "Ajouter un dossier…",
            action: #selector(handleMenuAddFolder),
            keyEquivalent: "o"
        )
        addFolderItem.target = self
        fileMenu.addItem(addFolderItem)

        let newSubfolderItem = NSMenuItem(
            title: isEN ? "New Subfolder…" : "Nouveau sous-dossier…",
            action: #selector(handleMenuNewSubfolder),
            keyEquivalent: "N"
        )
        newSubfolderItem.keyEquivalentModifierMask = [.command, .shift]
        newSubfolderItem.target = self
        fileMenu.addItem(newSubfolderItem)

        let scanItem = NSMenuItem(
            title: isEN ? "Scan Selected Folder" : "Analyser le dossier sélectionné",
            action: #selector(handleMenuScanActiveFolder),
            keyEquivalent: "r"
        )
        scanItem.target = self
        fileMenu.addItem(scanItem)

        let revealItem = NSMenuItem(
            title: isEN ? "Reveal in Finder" : "Afficher dans Finder",
            action: #selector(handleMenuRevealActiveFolder),
            keyEquivalent: "R"
        )
        revealItem.keyEquivalentModifierMask = [.command, .shift]
        revealItem.target = self
        fileMenu.addItem(revealItem)

        fileMenu.addItem(.separator())
        fileMenu.addItem(
            withTitle: isEN ? "Close Window" : "Fermer la fenêtre",
            action: #selector(NSWindow.performClose(_:)),
            keyEquivalent: "w"
        )
        fileMenuItem.submenu = fileMenu

        // 3. Edit Menu
        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: isEN ? "Edit" : "Édition")
        editMenu.addItem(withTitle: isEN ? "Undo" : "Annuler", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: isEN ? "Redo" : "Rétablir", action: Selector(("redo:")), keyEquivalent: "Z")
        let undoActionItem = NSMenuItem(
            title: isEN ? "Undo Last Action in Verso" : "Annuler la dernière action de Verso",
            action: #selector(handleMenuUndoLatestAction),
            keyEquivalent: "z"
        )
        undoActionItem.keyEquivalentModifierMask = [.command, .option]
        undoActionItem.target = self
        editMenu.addItem(undoActionItem)
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: isEN ? "Cut" : "Couper", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: isEN ? "Copy" : "Copier", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: isEN ? "Paste" : "Coller", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: isEN ? "Select All" : "Tout sélectionner", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenu.addItem(.separator())
        let findItem = NSMenuItem(
            title: isEN ? "Filter Subfolders…" : "Filtrer les sous-dossiers…",
            action: #selector(handleMenuFocusSearch),
            keyEquivalent: "f"
        )
        findItem.target = self
        editMenu.addItem(findItem)
        editMenuItem.submenu = editMenu

        // 4. View Menu
        let viewMenuItem = NSMenuItem()
        mainMenu.addItem(viewMenuItem)
        let viewMenu = NSMenu(title: isEN ? "View" : "Présentation")

        let toggleSidebarItem = NSMenuItem(
            title: isEN ? "Toggle Sidebar" : "Afficher/masquer la barre latérale",
            action: #selector(handleMenuToggleSidebar),
            keyEquivalent: "s"
        )
        toggleSidebarItem.keyEquivalentModifierMask = [.command, .control]
        toggleSidebarItem.target = self
        viewMenu.addItem(toggleSidebarItem)

        let toggleInspectorItem = NSMenuItem(
            title: isEN ? "Toggle Inspector" : "Afficher/masquer l'inspecteur",
            action: #selector(handleMenuToggleInspector),
            keyEquivalent: "i"
        )
        toggleInspectorItem.keyEquivalentModifierMask = [.command, .option]
        toggleInspectorItem.target = self
        viewMenu.addItem(toggleInspectorItem)

        viewMenu.addItem(.separator())
        let quickLookItem = NSMenuItem(
            title: isEN ? "Quick Look Selected Item" : "Coup d'œil sur l'élément sélectionné",
            action: #selector(handleMenuQuickLook),
            keyEquivalent: "y"
        )
        quickLookItem.target = self
        viewMenu.addItem(quickLookItem)

        viewMenu.addItem(.separator())
        let fullScreenItem = NSMenuItem(
            title: isEN ? "Enter Full Screen" : "Activer le mode plein écran",
            action: #selector(NSWindow.toggleFullScreen(_:)),
            keyEquivalent: "f"
        )
        fullScreenItem.keyEquivalentModifierMask = [.command, .control]
        viewMenu.addItem(fullScreenItem)
        viewMenuItem.submenu = viewMenu

        // 5. Window Menu
        let windowMenuItem = NSMenuItem()
        mainMenu.addItem(windowMenuItem)
        let windowMenu = NSMenu(title: isEN ? "Window" : "Fenêtre")
        windowMenu.addItem(
            withTitle: isEN ? "Minimize" : "Réduire",
            action: #selector(NSWindow.performMiniaturize(_:)),
            keyEquivalent: "m"
        )
        windowMenu.addItem(
            withTitle: isEN ? "Zoom" : "Réduire/agrandir",
            action: #selector(NSWindow.performZoom(_:)),
            keyEquivalent: ""
        )
        windowMenu.addItem(.separator())
        let openMainItem = NSMenuItem(
            title: isEN ? "Verso Workbench" : "Fenêtre Verso",
            action: #selector(handleMenuOpenWindow),
            keyEquivalent: "0"
        )
        openMainItem.target = self
        windowMenu.addItem(openMainItem)
        windowMenu.addItem(.separator())
        windowMenu.addItem(
            withTitle: isEN ? "Bring All to Front" : "Tout ramener au premier plan",
            action: #selector(NSApplication.arrangeInFront(_:)),
            keyEquivalent: ""
        )
        windowMenuItem.submenu = windowMenu
        NSApp.windowsMenu = windowMenu

        // 6. Help Menu
        let helpMenuItem = NSMenuItem()
        mainMenu.addItem(helpMenuItem)
        let helpMenu = NSMenu(title: isEN ? "Help" : "Aide")
        let repoHelpItem = NSMenuItem(
            title: isEN ? "Verso Documentation on GitHub" : "Documentation Verso sur GitHub",
            action: #selector(handleMenuOpenDocs),
            keyEquivalent: ""
        )
        repoHelpItem.target = self
        helpMenu.addItem(repoHelpItem)
        helpMenuItem.submenu = helpMenu
        NSApp.helpMenu = helpMenu

        NSApp.mainMenu = mainMenu
    }

    @objc private func handleMenuOpenWindow() {
        windowController.showWindow()
    }

    @objc private func handleMenuAddFolder() {
        Task { @MainActor [weak self] in
            guard let self else { return }
            let prevIDs = Set(self.daemon.rules.map(\.id))
            _ = await self.daemon.pickAndAddFolder(defaultMode: .subfolders)
            self.windowController.showWindow()
            if let created = self.daemon.rules.first(where: { !prevIDs.contains($0.id) }) {
                self.windowController.sendMenuAction("selectRule", addedRuleID: created.id.uuidString)
            }
        }
    }

    @objc private func handleMenuTogglePause() {
        Task { @MainActor [weak self] in
            guard let self else { return }
            _ = await self.daemon.setGlobalPause(!self.daemon.isGloballyPaused)
        }
    }

    @objc private func handleMenuToggleMenuBarExtra() {
        Task { @MainActor [weak self] in
            guard let self else { return }
            _ = await self.daemon.setShowMenuBarExtra(!self.daemon.showMenuBarExtra)
        }
    }

    @objc private func handleMenuUndoLatestAction() {
        Task { @MainActor [weak self] in
            guard let self else { return }
            if self.windowController.isWindowOpen {
                // The workbench runs the undo, so its photos are updated too.
                self.windowController.sendMenuAction("undoLatestAction")
            } else {
                _ = await self.daemon.undoLatestAction()
            }
        }
    }

    @objc private func handleMenuFocusSearch() {
        windowController.sendMenuAction("focusSubfolderSearch")
    }

    @objc private func handleMenuNewSubfolder() {
        windowController.sendMenuAction("newSubfolder")
    }

    @objc private func handleMenuScanActiveFolder() {
        windowController.sendMenuAction("scanSelectedRule")
    }

    @objc private func handleMenuRevealActiveFolder() {
        windowController.sendMenuAction("revealSelectedRule")
    }

    @objc private func handleMenuToggleSidebar() {
        windowController.sendMenuAction("toggleSidebar")
    }

    @objc private func handleMenuToggleInspector() {
        windowController.sendMenuAction("toggleInspector")
    }

    @objc private func handleMenuQuickLook() {
        windowController.sendMenuAction("quickLookSelected")
    }

    @objc private func handleMenuOpenDocs() {
        if let url = URL(string: "https://github.com/coredium98/Verso") {
            NSWorkspace.shared.open(url)
        }
    }
}

@main
enum VersoEntrypoint {
    private static let bundleIdentifier = "io.github.coredium98.Verso"

    static func main() {
        let currentPID = ProcessInfo.processInfo.processIdentifier
        let existingInstances = NSRunningApplication.runningApplications(withBundleIdentifier: bundleIdentifier)
            .filter { $0.processIdentifier != currentPID }

        if let activeInstance = existingInstances.first {
            activeInstance.activate()
            exit(0)
        }

        let app = NSApplication.shared
        let delegate = MainActor.assumeIsolated {
            VersoAppDelegate()
        }
        app.delegate = delegate
        app.run()
    }
}
