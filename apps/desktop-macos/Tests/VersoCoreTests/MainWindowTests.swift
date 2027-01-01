import AppKit
import Foundation
import Testing
import VersoSystem
@testable import VersoApp

@Suite("The window of Verso", .serialized)
@MainActor
struct MainWindowTests {
    @Test("Opens the folders above the selection once, and keeps what is open when the folders change")
    func revealsSelection() async throws {
        try await withArchive(["1990s/Lake/a.jpg"]) { archive in
            let (model, id) = (archive.controller.model, archive.ruleID)
            archive.controller.selectFolder("\(id)/1990s/Lake")
            #expect(model.expandedFolderIDs == [id, "\(id)/1990s"])
            #expect(model.selectedRule?.id == id && model.openSubfolder == "1990s/Lake")
            #expect(archive.controller.window?.subtitle.hasSuffix("Archive / 1990s / Lake") == true)

            model.expandedFolderIDs = []
            await archive.controller.readLibrary()
            #expect(model.expandedFolderIDs.isEmpty, "A folder that the person closed stays closed")
            #expect(model.selectedFolderID == "\(id)/1990s/Lake")

            try FileManager.default.removeItem(at: archive.folder.appendingPathComponent("1990s/Lake"))
            await archive.daemon.folders.change("scanRuleNow", ["ruleID": id])
            await archive.controller.readLibrary()
            #expect(model.selectedFolderID == id, "The watched folder stays when its subfolder is gone")
        }
    }

    @Test("An album is chosen like a folder, with its own actions, and its tabs go back to the folder")
    func choosesAlbum() async throws {
        struct NewAlbum: Encodable, Sendable {
            let name: String
            let filePaths: [String]
        }
        try await withArchive(["a.jpg"]) { archive in
            let (controller, model) = (archive.controller, archive.controller.model)
            controller.selectTab(.organize)
            await controller.change("createAlbum", NewAlbum(name: "Rose", filePaths: [archive.path("a.jpg")]))
            await controller.readLibrary()
            let album = try #require(model.albums.first)
            controller.selectFolder(album.id)
            #expect(model.openItem?.name == "Rose" && model.subtitle == "Album")
            #expect(model.openItem?.actions == [.renameAlbum, .removeAlbum])
            // The commands of a watched folder, such as looking for new photos, do not apply.
            #expect(model.selectedRule == nil && model.activeTab == .studio)
            controller.selectTab(.overview)
            #expect(model.selectedFolderID == archive.ruleID && model.screen == .overview)
        }
    }

    @Test("Without a folder, the window asks for one. It opens the folder of the last time")
    func remembersFolder() async throws {
        let name = "VersoTests-\(UUID().uuidString)"
        let settings = try #require(UserDefaults(suiteName: name))
        defer { settings.removePersistentDomain(forName: name) }
        try await withDaemon { daemon in
            let controller = MainWindowController(daemon: daemon, settings: settings)
            controller.makeWindow()
            try await until { controller.model.isReady }
            #expect(controller.model.screen == .noFolder)
            let base = FileManager.default.temporaryDirectory.appendingPathComponent("VersoFolders-\(UUID().uuidString)")
            defer { try? FileManager.default.removeItem(at: base) }
            let folders = ["One", "Two"].map { base.appendingPathComponent($0, isDirectory: true) }
            for folder in folders {
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            }
            let id = try #require(await daemon.folders.add(folders))
            try await until { controller.model.folders.count == 2 }
            #expect(controller.model.screen == .overview)
            controller.selectFolder(id)
            controller.selectTab(.organize)
            controller.window?.close()

            controller.makeWindow()
            defer { controller.window?.close() }
            try await until { controller.model.isReady }
            #expect(controller.model.selectedFolderID == id && controller.model.screen == .organize)
        }
    }

    @Test("A refusal of the core is shown once")
    func showsRefusal() async throws {
        try await withArchive(["scan.jpg"]) { archive in
            await archive.daemon.folders.change("setMasterFilesLocked", ["locked": true])
            let refused = await archive.controller.change("executeNumberExisting", ["ruleID": archive.ruleID])
            #expect(refused == nil)
            try await until { archive.controller.window?.attachedSheet != nil }
            let alert = try #require(archive.controller.window?.attachedSheet)
            archive.controller.window?.endSheet(alert)
            try await until { archive.controller.library?.lastError == nil }
            #expect(archive.controller.window?.attachedSheet == nil)
            #expect(archive.names == ["scan.jpg"])
        }
    }

    @Test("The Photo menu needs chosen photos on the screen, and leaves its keys to the text")
    func allowsPhotoActions() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let controller = archive.controller
            @MainActor func allowed() -> [PhotoAction] { PhotoAction.allCases.filter { controller.canRun($0) } }
            #expect(allowed().isEmpty)
            archive.browser.select([archive.path("a.jpg")])
            #expect(allowed() == PhotoAction.allCases.filter { $0 != .removeFromAlbum })
            archive.browser.select([archive.path("a.jpg"), archive.path("b.jpg")])
            let forOne: [PhotoAction] = [.rename, .crop, .tagFaces, .restoreColors, .splitScan, .removeFromAlbum]
            #expect(allowed() == PhotoAction.allCases.filter { !forOne.contains($0) })
            let field = NSTextField(string: "Rose")
            controller.window?.contentView?.addSubview(field)
            controller.window?.makeFirstResponder(field)
            #expect(allowed().isEmpty)
            field.removeFromSuperview()
            controller.selectTab(.organize)
            #expect(allowed().isEmpty, "The photos are behind another screen")
        }
    }

    /// The app with an empty state in its own folder.
    private func withDaemon(_ body: (DaemonController) async throws -> Void) async throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("VersoWindow-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: base) }
        let daemon = DaemonController(directory: base)
        defer { daemon.shutdown() }
        await daemon.folders.change("setLanguage", ["language": "en"])
        try await body(daemon)
    }

    @Test("The menus follow the language, the tab and the selected folder")
    func buildsMenus() async throws {
        try await withDaemon { daemon in
            let controller = MainWindowController(daemon: daemon)
            let settings = SettingsWindowController(daemon: daemon, windowController: controller)
            let menus = MainMenu(daemon: daemon, windowController: controller, settings: settings)
            let previous = NSApp.mainMenu
            defer { NSApp.mainMenu = previous }
            menus.update()
            @MainActor func titles() -> [String]? { NSApp.mainMenu?.items.compactMap(\.submenu?.title) }
            #expect(titles() == ["Verso", "File", "Edit", "View", "Photo", "Folder", "Window", "Help"])

            // Without the colon, macOS finds nobody to do the action and the item stays gray.
            let edit = try #require(NSApp.mainMenu?.items[2].submenu)
            let actions = edit.items.filter { $0.target == nil }.compactMap(\.action).map(NSStringFromSelector)
            #expect(actions.filter { $0.hasSuffix(":") } == actions)
            #expect(actions.contains("copy:"))

            let view = try #require(NSApp.mainMenu?.items[3].submenu)
            #expect(!menus.validateMenuItem(view.items[1]), "There is no window yet")
            let photos = FileManager.default.temporaryDirectory.appendingPathComponent("VersoMenu-\(UUID().uuidString)")
            try FileManager.default.createDirectory(at: photos, withIntermediateDirectories: true)
            defer { try? FileManager.default.removeItem(at: photos) }
            _ = await daemon.folders.add([photos])
            controller.makeWindow()
            defer { controller.window?.close() }
            try await until { controller.model.selectedRule != nil }
            controller.selectTab(.studio)
            controller.window?.orderBack(nil)
            #expect(menus.validateMenuItem(view.items[1]))
            let photo = try #require(NSApp.mainMenu?.items[4].submenu)
            let openWith = try #require(photo.items[1].submenu)
            openWith.delegate?.menuNeedsUpdate?(openWith)
            #expect(openWith.items.map(\.title) == ["Other…"], "No photo is chosen")
            let other = try #require(openWith.items.first)
            let validator = try #require(other.target as? any NSMenuItemValidation)
            #expect(!validator.validateMenuItem(other))
            let picture = FileManager.default.temporaryDirectory.appendingPathComponent("Verso-\(UUID().uuidString).jpg")
            try TestPicture.write(TestPicture.grid(cell: 16), to: picture)
            defer { try? FileManager.default.removeItem(at: picture) }
            controller.model.choosePhotos(1, [picture.path])
            openWith.delegate?.menuNeedsUpdate?(openWith)
            #expect(validator.validateMenuItem(other))
            #expect(openWith.items.contains { ($0.representedObject as? String)?.hasSuffix("/Preview.app") == true })
            #expect(openWith.items.last?.title == "Other…")
            #expect(openWith.items.dropLast().allSatisfy { $0.isSeparatorItem || $0.image != nil })

            let states = view.items.prefix(3).map { item in
                _ = menus.validateMenuItem(item)
                return item.state
            }
            #expect(states == [.off, .on, .off])

            await daemon.folders.change("setLanguage", ["language": "fr"])
            menus.update()
            #expect(titles() == ["Verso", "Fichier", "Édition", "Présentation", "Photo", "Dossier", "Fenêtre", "Aide"])
        }
    }

    @Test("The logo knows the colour that System Settings wrote")
    func readsColorOfMac() throws {
        let name = "VersoTests.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: name))
        defer { defaults.removePersistentDomain(forName: name) }
        let written: [(Int, WatchedFolders.AccentColor)] = [
            (-1, .graphite), (0, .red), (1, .orange), (2, .yellow), (3, .green), (4, .blue), (5, .purple), (6, .pink),
            // A colour that a later macOS could add.
            (42, .system),
        ]
        for (number, color) in written {
            defaults.set(number, forKey: "AppleAccentColor")
            #expect(WatchedFolders.AccentColor.ofMac(defaults) == color)
        }
    }

    @Test("The settings window follows the language and the settings changed elsewhere")
    func showsSettings() async throws {
        try await withDaemon { daemon in
            let main = MainWindowController(daemon: daemon)
            let settings = SettingsWindowController(daemon: daemon, windowController: main)
            settings.makeWindow()
            let window = try #require(settings.window)
            defer { window.close() }
            let tabs = try #require(window.contentViewController as? NSTabViewController)
            #expect(tabs.tabViewItems.map(\.label) == ["General", "Photo Analysis", "Permissions", "Protection", "Updates"])
            #expect(window.title == "General")

            await daemon.folders.change("setPreferences", ["appearance": "dark"])
            #expect(daemon.folders.state.preferences.accentColor == .system)
            for color in WatchedFolders.AccentColor.allCases {
                await daemon.folders.change("setPreferences", ["accentColor": color])
                #expect(settings.model.state.preferences.accentColor == color)
            }
            await daemon.folders.change("setMasterFilesLocked", ["locked": true])
            await daemon.folders.change("setLanguage", ["language": "fr"])
            #expect(daemon.folders.state.preferences.appearance == .dark)
            #expect(WatchedFolders.Appearance.dark.forWindows?.name == .darkAqua)
            #expect(WatchedFolders.Appearance.system.forWindows == nil)
            #expect(daemon.folders.state.preferences.checksForUpdates)
            #expect(daemon.folders.state.masterFilesLocked)
            #expect(window.title == "Général")
        }
    }

    @Test("The title, the toolbar and the menus describe the open folder")
    func showsState() async throws {
        try await withArchive(["a.jpg", "B/b.jpg"]) { archive in
            let controller = archive.controller
            let window = try #require(controller.window)
            controller.selectTab(.overview)
            #expect(window.title == "Archive" && window.subtitle.hasSuffix(" / Archive"))
            let items = try #require(window.toolbar?.items)
            let tabs = try #require(items.compactMap { $0 as? NSToolbarItemGroup }.first)
            #expect(tabs.subitems.map(\.label) == ["Overview", "Photos", "Organization"])
            #expect(tabs.selectedIndex == 0)
            #expect(items.contains { $0.toolTip == "Show Inspector" })

            let menu = NSMenu()
            FolderMenu(windowController: controller).menuNeedsUpdate(menu)
            #expect(menu.items.filter { !$0.isSeparatorItem }.map(\.title) == [
                controller.model.text.makeBook, "Scan", "Clean Up Spaces…", "Capitalize Subfolders…", "Number the Files…",
                "Copy Path", "Show in Finder", "Pause Watching", "Stop Watching…",
            ])

            await archive.daemon.folders.change("setLanguage", ["language": "fr"])
            #expect(window.toolbar?.items.contains { $0.toolTip == "Afficher l'inspecteur" } == true)
        }
    }
}
