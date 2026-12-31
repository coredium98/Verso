import AppKit
import Foundation
import Testing
import VersoMetadata
import WebKit
@testable import VersoApp

/// Real photos in a real folder, in the window of the app.
@Suite("Photos screen", .serialized)
@MainActor
struct PhotoScreenTests {
    private struct Archive {
        let folder: URL
        let ruleID: String
        let daemon: DaemonController
        let controller: WebWindowController

        @MainActor var browser: PhotoBrowser { controller.browser }
        @MainActor var names: [String] { browser.shownPaths.map { ($0 as NSString).lastPathComponent } }
        /// As Verso writes it: macOS has two names for its temporary folder.
        @MainActor func path(_ name: String) -> String {
            browser.shownPaths.first { $0.hasSuffix("/Archive/" + name) } ?? folder.path + "/" + name
        }
    }

    /// `withPage` also runs the web interface, which still shows the details of the chosen photos.
    private func withArchive(
        _ files: [String], withPage: Bool = false, _ body: (Archive) async throws -> Void
    ) async throws {
        let base = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoPhotos-\(UUID().uuidString)", isDirectory: true)
        let folder = base.appendingPathComponent("Archive", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: base) }
        for file in files {
            let url = folder.appendingPathComponent(file)
            try FileManager.default.createDirectory(
                at: url.deletingLastPathComponent(), withIntermediateDirectories: true
            )
            try TestPicture.write(TestPicture.grid(cell: 16), to: url)
        }
        let daemon = DaemonController(directory: base.appendingPathComponent("Support"))
        defer { daemon.shutdown() }
        await daemon.folders.change("setLanguage", ["language": "en"])
        // Verso would give its own names to the photos that arrive.
        await daemon.folders.change("setGlobalPause", ["paused": true])
        let id = try #require(await daemon.folders.add([folder]))
        let controller = WebWindowController(daemon: daemon)
        controller.makeWindow()
        // The page chooses the open tab itself.
        if !withPage { controller.webView?.loadHTMLString("", baseURL: nil) }
        defer { controller.window?.close() }
        controller.window?.orderBack(nil)
        if withPage {
            try await showPhotos(of: controller)
        } else {
            controller.apply(try update("""
            { "activeTab": "studio", "selectedFolderID": "\(id)", "folders": [{
              "id": "\(id)", "ruleID": "\(id)", "relativePath": null, "name": "Archive", "detail": "",
              "isPaused": false, "actions": [], "children": [{
                "id": "\(id)/B", "ruleID": "\(id)", "relativePath": "B", "name": "B", "detail": "",
                "isPaused": false, "actions": [], "children": []
              }]
            }] }
            """))
        }
        controller.browser.sort(by: .name, isDescending: false)
        controller.browser.show(as: .grid)
        try await until { controller.browser.shownPaths.count == files.count }
        let root = try #require(daemon.folders.folder(id)?.path)
        try await body(Archive(folder: URL(fileURLWithPath: root), ruleID: id, daemon: daemon, controller: controller))
    }

    private func showPhotos(of controller: WebWindowController) async throws {
        try await until { controller.model.selectedFolderID != nil }
        controller.send(NativeMenuAction(.selectTab, value: "studio"))
        try await until { controller.model.showsPhotos }
    }

    private func update(_ json: String) throws -> WindowUpdate {
        try JSONDecoder().decode(WindowUpdate.self, from: Data(json.utf8))
    }

    private func until(
        _ location: SourceLocation = #_sourceLocation, _ condition: () -> Bool
    ) async throws {
        for _ in 0..<100 {
            if condition() { return }
            try await Task.sleep(for: .milliseconds(50))
        }
        Issue.record("It never happened", sourceLocation: location)
    }

    private func isTrue(_ code: String, in page: WKWebView) async throws -> Bool {
        try await page.callAsyncJavaScript("return Boolean(\(code))", contentWorld: .page) as? Bool == true
    }

    private func find<View: NSView>(_ type: View.Type, in view: NSView?) -> View? {
        (view as? View) ?? view?.subviews.lazy.compactMap { find(type, in: $0) }.first
    }

    private func press(_ key: String, in view: NSView) throws {
        let event = try #require(NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: [], timestamp: 0,
            windowNumber: view.window?.windowNumber ?? 0, context: nil,
            characters: key, charactersIgnoringModifiers: key, isARepeat: false, keyCode: 0
        ))
        view.keyDown(with: event)
    }

    @Test("Shows the photos folder by folder, and a list in the order of the names")
    func showsFolders() async throws {
        try await withArchive(["scan 10.jpg", "scan 9.jpg", "B/1.jpg"]) { archive in
            #expect(archive.browser.sections.map(\.folder) == ["", "B"])
            #expect(archive.names == ["scan 9.jpg", "scan 10.jpg", "1.jpg"])
            let grid = try #require(find(PhotoCollectionView.self, in: archive.controller.window?.contentView))
            #expect(grid.numberOfSections == 2)
            #expect(grid.numberOfItems(inSection: 0) == 2)

            archive.browser.show(as: .list)
            try await until { archive.names == ["1.jpg", "scan 9.jpg", "scan 10.jpg"] }
            let list = try #require(find(PhotoTableView.self, in: archive.controller.window?.contentView))
            #expect(list.numberOfRows == 3)
            #expect(list.enclosingScrollView?.isHidden == false)
            #expect(grid.enclosingScrollView?.isHidden == true)

            // A click on the heading sends this.
            list.sortDescriptors = [NSSortDescriptor(key: "name", ascending: false)]
            try await until { archive.names == ["scan 10.jpg", "scan 9.jpg", "1.jpg"] }
        }
    }

    @Test("The choice of the grid, of the keys and of the menus is the same")
    func choosesPhotos() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg"]) { archive in
            let controller = archive.controller, browser = archive.browser
            let grid = try #require(find(PhotoCollectionView.self, in: controller.window?.contentView))
            @MainActor func allowed() -> [PhotoAction] { PhotoAction.allCases.filter(controller.canRun) }
            #expect(allowed().isEmpty)

            grid.selectAll(nil)
            #expect(browser.selection.count == 3)
            #expect(grid.selectionIndexPaths.count == 3)
            #expect(!allowed().contains(.rename), "One name cannot be given to three photos")
            #expect(allowed().contains(.trash))

            try press("\u{1b}", in: grid)
            #expect(browser.selection.isEmpty)
            #expect(grid.selectionIndexPaths.isEmpty)

            browser.select([archive.path("b.jpg")], reveals: true)
            #expect(grid.selectionIndexPaths == [IndexPath(item: 1, section: 0)])
            #expect(allowed() == PhotoAction.allCases.filter { $0 != .removeFromAlbum })
            let menu = controller.photoMenu.contextMenu()
            #expect(menu.items.first?.title == "Open Large")
            #expect(!menu.items.contains { $0.title == "Remove from Album" })

            grid.copy(nil)
            let copied = NSPasteboard.general.readObjects(forClasses: [NSURL.self]) as? [URL]
            #expect(copied?.map(\.lastPathComponent) == ["b.jpg"])

            // What another app receives when the photo is dragged to it.
            let dragged = grid.delegate?.collectionView?(grid, pasteboardWriterForItemAt: IndexPath(item: 1, section: 0))
            #expect((dragged as? NSURL)?.path == archive.path("b.jpg"))

            // The interface chooses the next photo after a saved date.
            controller.apply(try update(#"{ "selectedPhotos": ["\#(archive.path("c.jpg"))"] }"#))
            #expect(grid.selectionIndexPaths == [IndexPath(item: 2, section: 0)])
        }
    }

    @Test("Filters and searches, and forgets a chosen photo that is not shown anymore")
    func searches() async throws {
        try await withArchive(["a.jpg", "b.jpg", "B/c.jpg"]) { archive in
            let browser = archive.browser
            let saved = await archive.daemon.photos.apply(ApplyMetadataBatchPayloadDTO(
                filePaths: [archive.path("a.jpg")],
                patch: MediaMetadataPatch(rating: 5, people: ["Rose"]),
                undoGroupID: nil
            ))
            #expect(saved.updatedCount == 1)
            try await until { browser.counts.favorites == 1 }
            browser.selectAll()

            browser.look(for: "rose")
            try await until { archive.names == ["a.jpg"] }
            #expect(browser.selection == [archive.path("a.jpg")])
            let found = await browser.suggestions(for: "ro")
            #expect(found.map(\.label) == ["Rose"])

            browser.look(for: "nobody")
            try await until { browser.sections.isEmpty }
            #expect(browser.selection.isEmpty)
            browser.clearSearch()
            browser.filter(by: .favorites)
            try await until { archive.names == ["a.jpg"] }

            browser.filter(by: .all)
            archive.controller.selectFolder("\(archive.ruleID)/B")
            try await until { archive.names == ["c.jpg"] }
            browser.look(for: "a.jpg")
            try await until { browser.sections.isEmpty }
            browser.searchWholeFolder(true)
            try await until { archive.names == ["a.jpg"] }
        }
    }

    @Test("Photos dropped in the sidebar join an album or move to a folder")
    func dropsPhotos() async throws {
        try await withArchive(["a.jpg", "b.jpg", "B/c.jpg"]) { archive in
            let controller = archive.controller, browser = archive.browser
            struct NewAlbum: Encodable, Sendable {
                let name: String
                let filePaths: [String]
            }
            struct Answer: Decodable {
                struct Album: Decodable { let id: String }
                let albums: [Album]
            }
            await archive.daemon.folders.change("createAlbum", NewAlbum(name: "Rose", filePaths: []))
            let snapshot = try JSONDecoder().decode(
                Answer.self, from: Data(try await archive.daemon.folders.snapshot().text.utf8)
            )
            let id = try #require(snapshot.albums.first?.id)
            controller.apply(try update("""
            { "albums": [{ "id": "\(id)", "ruleID": "\(id)", "relativePath": null, "name": "Rose", "detail": "",
              "isPaused": false, "isSmart": false, "actions": [], "children": [] }] }
            """))
            let album = try #require(controller.model.albums.first)
            let subfolder = try #require(controller.model.folders.first?.children.first)
            let photo = URL(fileURLWithPath: archive.path("a.jpg"))

            #expect(!controller.dropPhotos([URL(fileURLWithPath: "/elsewhere/z.jpg")], on: album))
            #expect(controller.dropPhotos([photo], on: album))
            controller.selectFolder(id)
            try await until { archive.names == ["a.jpg"] }
            browser.selectAll()
            #expect(controller.canRun(.removeFromAlbum))

            #expect(controller.dropPhotos([photo], on: subfolder))
            try await until { FileManager.default.fileExists(atPath: archive.path("B/a.jpg")) }
            #expect(!FileManager.default.fileExists(atPath: photo.path))
            // The album follows its photo.
            try await until { browser.shownPaths == [archive.path("B/a.jpg")] }
        }
    }

    @Test("A chosen photo stays chosen when its name changes")
    func followsNewName() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let browser = archive.browser
            let old = archive.path("a.jpg")
            let new = (old as NSString).deletingLastPathComponent + "/Rose.jpg"
            browser.select([old])
            await archive.daemon.folders.change("renamePhoto", ["filePath": old, "name": "Rose"])
            // The interface knows the new name before the photos are listed again, and while the
            // window still waits for an answer about the old names.
            browser.sort(by: .name, isDescending: true)
            archive.controller.apply(try update(#"{ "selectedPhotos": ["\#(new)"] }"#))
            try await until { browser.selection == [new] }
            #expect(archive.names == ["Rose.jpg", "b.jpg"])

            archive.controller.apply(try update(#"{ "selectedPhotos": ["/gone.jpg"] }"#))
            try await until { browser.selection.isEmpty && browser.awaited.isEmpty }
        }
    }

    @Test("The search belongs to the photos: the other screens have their own")
    func showsPhotoTools() async throws {
        try await withArchive(["a.jpg"]) { archive in
            let controller = archive.controller
            let screen = try #require(find(PhotoCollectionView.self, in: controller.window?.contentView))
            #expect(!screen.isHiddenOrHasHiddenAncestor)
            @MainActor func search() -> NSToolbarItem? {
                controller.window?.toolbar?.items.first { $0 is NSSearchToolbarItem }
            }
            if #available(macOS 15, *) { #expect(search()?.isHidden == false) }
            controller.apply(try update(#"{ "activeTab": "overview" }"#))
            #expect(screen.isHiddenOrHasHiddenAncestor)
            if #available(macOS 15, *) { #expect(search()?.isHidden == true) }
        }
    }

    @Test("The web interface describes the chosen photos, changes them and goes to the next one")
    func worksWithPage() async throws {
        try await withArchive(["a.jpg", "b.jpg"], withPage: true) { archive in
            let controller = archive.controller, browser = archive.browser
            let page = try #require(controller.webView)
            let a = archive.path("a.jpg"), b = archive.path("b.jpg")
            browser.select([a])
            let panel = "document.querySelector('.studio-side-panel')?.textContent"
            for _ in 0..<100 where try await !isTrue("\(panel).includes('a.jpg')", in: page) {
                try await Task.sleep(for: .milliseconds(50))
            }
            #expect(try await isTrue("\(panel).includes('a.jpg')", in: page))
            #expect(try await !isTrue("document.querySelector('.studio-tile')", in: page), "Only shown once")

            let grid = try #require(find(PhotoCollectionView.self, in: controller.window?.contentView))
            try press("4", in: grid)
            try await until { browser.photo(a)?.rating == 4 }
            try press(".", in: grid)
            try await until { browser.photo(a)?.rating == 5 && browser.counts.favorites == 1 }
            try await until { controller.model.notice != nil }

            try press(" ", in: grid)
            try await until { controller.model.isPhotoOpen }
            #expect(grid.isHiddenOrHasHiddenAncestor)
            func key(_ name: String) -> String {
                "window.dispatchEvent(new KeyboardEvent('keydown', { key: '\(name)', bubbles: true })) || true"
            }
            // The arrows of the large view choose the photo in the grid too.
            #expect(try await isTrue(key("ArrowRight"), in: page))
            try await until { browser.selection == [b] }
            #expect(try await isTrue(key("Escape"), in: page))
            try await until { !controller.model.isPhotoOpen }
            #expect(!grid.isHiddenOrHasHiddenAncestor)
        }
    }
}
