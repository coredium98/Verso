import AppKit
import Foundation
import Testing
import VersoSystem
import WebKit
@testable import VersoApp

@Suite("Native window around the interface")
@MainActor
struct MainWindowTests {
    private func update(_ json: String) throws -> WindowUpdate {
        try JSONDecoder().decode(WindowUpdate.self, from: Data(json.utf8))
    }

    /// A watched folder "r1" with the subfolders "1990s" and "1990s/Été".
    private let folders = """
    "folders": [{
      "id": "r1", "ruleID": "r1", "relativePath": null, "name": "Photos", "detail": "2", "isPaused": false,
      "actions": [
        { "id": "scan", "title": "Scan Now" },
        { "id": "remove", "title": "Stop Watching…", "isDestructive": true }
      ],
      "children": [{
        "id": "r1/1990s", "ruleID": "r1", "relativePath": "1990s", "name": "1990s", "detail": "",
        "isPaused": false, "actions": [], "children": [{
          "id": "r1/1990s/Été", "ruleID": "r1", "relativePath": "1990s/Été", "name": "Été", "detail": "3",
          "isPaused": false, "actions": [], "children": []
        }]
      }]
    }]
    """

    @Test("Opens the folders above the selection, even when the list arrives later")
    func revealsSelection() throws {
        let model = WindowModel()
        model.apply(try update(#"{ "selectedFolderID": "r1/1990s/Été", "selectionRequest": 0 }"#))
        #expect(model.expandedFolderIDs.isEmpty)
        model.apply(try update("{ \(folders) }"))
        #expect(model.expandedFolderIDs == ["r1", "r1/1990s"])
        #expect(model.selectedRule?.id == "r1")

        model.expandedFolderIDs = []
        model.apply(try update("{ \(folders) }"))
        #expect(model.expandedFolderIDs.isEmpty, "A folder that the person closed stays closed")
    }

    @Test("Ignores a late answer to an earlier choice")
    func keepsNewestChoice() throws {
        let model = WindowModel()
        model.apply(try update(#"{ "selectedFolderID": "r1", "selectionRequest": 0, \#(folders) }"#))
        #expect(model.choose("r1") == nil)
        #expect(model.choose("r1/1990s")?.request == 1)
        let newest = try #require(model.choose("r1/1990s/Été"))
        #expect(newest.request == 2)
        #expect(newest.folder.relativePath == "1990s/Été")

        model.apply(try update(#"{ "selectedFolderID": "r1/1990s", "selectionRequest": 1 }"#))
        #expect(model.selectedFolderID == "r1/1990s/Été")
        model.apply(try update(#"{ "selectedFolderID": "r1", "selectionRequest": 2 }"#))
        #expect(model.selectedFolderID == "r1")
    }

    @Test("An album is chosen like a folder, with its own actions")
    func choosesAlbum() throws {
        let model = WindowModel()
        let albums = """
        "albums": [{
          "id": "a1", "ruleID": "a1", "relativePath": null, "name": "Mamie", "detail": "2", "isPaused": false,
          "isSmart": false, "actions": [{ "id": "renameAlbum", "title": "Rename Album…" }], "children": []
        }]
        """
        model.apply(try update(#"{ "selectedFolderID": "r1", \#(folders), \#(albums) }"#))
        #expect(model.openItem?.id == "r1")
        #expect(model.choose("a1")?.folder.name == "Mamie")
        #expect(model.openItem?.actions.map(\.id) == ["renameAlbum"])
        // The commands of a watched folder, such as looking for new photos, do not apply.
        #expect(model.selectedRule == nil)
    }

    @Test("The Photo menu follows the photos that the interface chose, and leaves its keys to the text")
    func allowsPhotoActions() async throws {
        try await withDaemon { daemon in
            let controller = WebWindowController(daemon: daemon)
            controller.makeWindowWithoutPage()
            defer { controller.window?.close() }
            controller.window?.orderBack(nil)
            // The web interface shows no path: only the native photos can go to the Finder.
            let native: [PhotoAction] = [.quickLook, .reveal, .removeFromAlbum, .tagFaces, .restoreColors, .splitScan]
            let known = PhotoAction.allCases.filter { !native.contains($0) }
            @MainActor func allowed() -> [PhotoAction] { PhotoAction.allCases.filter { controller.canRun($0) } }
            #expect(allowed().isEmpty)
            controller.apply(try update(#"{ "activeTab": "overview", "selectedPhotoCount": 1 }"#))
            #expect(allowed() == known)
            controller.apply(try update(#"{ "selectedPhotoCount": 2 }"#))
            #expect(allowed() == known.filter { $0 != .rename && $0 != .crop })
            controller.window?.makeFirstResponder(controller.webView)
            controller.apply(try update(#"{ "isEditingText": true }"#))
            #expect(allowed().isEmpty)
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
            let controller = WebWindowController(daemon: daemon)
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
            controller.makeWindowWithoutPage()
            defer { controller.window?.close() }
            controller.apply(try update(#"{ "activeTab": "studio", "selectedFolderID": "r1", \#(folders) }"#))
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
            controller.apply(try update(
                #"{ "selectedPhotoCount": 1, "selectedFormatSamples": ["\#(picture.path)"] }"#
            ))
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

    @Test("Gives the page the accent colour of macOS")
    func givesSystemColours() async throws {
        let page = WKWebView()
        _ = try await page.evaluateJavaScript(SystemLook.script)
        let accent = try await page.evaluateJavaScript(
            "document.documentElement.style.getPropertyValue('--system-accent-dark')"
        ) as? String
        #expect(accent?.wholeMatch(of: /#[0-9a-f]{6}/) != nil)
        #expect(WatchedFolders.Appearance.system.forWindows == nil)
        #expect(WatchedFolders.Appearance.dark.forWindows?.name == .darkAqua)
    }

    @Test("The settings window follows the language and the settings changed elsewhere")
    func showsSettings() async throws {
        try await withDaemon { daemon in
            let main = WebWindowController(daemon: daemon)
            let settings = SettingsWindowController(daemon: daemon, windowController: main)
            settings.makeWindow()
            let window = try #require(settings.window)
            defer { window.close() }
            let tabs = try #require(window.contentViewController as? NSTabViewController)
            #expect(tabs.tabViewItems.map(\.label) == ["General", "Photo Analysis", "Permissions", "Protection", "Updates"])
            #expect(window.title == "General")

            await daemon.folders.change("setPreferences", ["appearance": "dark"])
            await daemon.folders.change("setMasterFilesLocked", ["locked": true])
            await daemon.folders.change("setLanguage", ["language": "fr"])
            #expect(daemon.folders.state.preferences.appearance == .dark)
            #expect(daemon.folders.state.preferences.checksForUpdates)
            #expect(daemon.folders.state.masterFilesLocked)
            #expect(window.title == "Général")
        }
    }

    @Test("Shows the state of the interface in the title, the toolbar and the menus")
    func showsState() async throws {
        try await withDaemon { daemon in
            let controller = WebWindowController(daemon: daemon)
            controller.makeWindowWithoutPage()
            let window = try #require(controller.window)
            defer { window.close() }

            controller.apply(try update("""
            { "title": "Photos", "subtitle": "Archive / Photos", "activeTab": "overview", "isInspectorVisible": false,
              "selectedFolderID": "r1", "selectionRequest": 0, \(folders) }
            """))
            #expect(window.title == "Photos")
            #expect(window.subtitle == "Archive / Photos")
            let items = try #require(window.toolbar?.items)
            let tabs = try #require(items.compactMap { $0 as? NSToolbarItemGroup }.first)
            #expect(tabs.subitems.map(\.label) == ["Overview", "Photos", "Organization"])
            #expect(tabs.selectedIndex == 0)
            #expect(items.contains { $0.toolTip == "Show Inspector" })

            let menu = NSMenu()
            let folderMenu = FolderMenu(windowController: controller)
            folderMenu.menuNeedsUpdate(menu)
            #expect(menu.items.map(\.title) == ["Scan Now", "", "Stop Watching…"])

            await daemon.folders.change("setLanguage", ["language": "fr"])
            #expect(window.toolbar?.items.contains { $0.toolTip == "Afficher l'inspecteur" } == true)
        }
    }
}

extension WebWindowController {
    /// The web interface also says what the window must show, whenever it is ready. A test that
    /// says it itself runs without it.
    func makeWindowWithoutPage() {
        makeWindow()
        webView?.loadHTMLString("", baseURL: nil)
    }
}
