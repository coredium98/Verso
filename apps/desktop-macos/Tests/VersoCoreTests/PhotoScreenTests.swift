import AppKit
import Foundation
import Testing
@testable import VersoMetadata
import WebKit
@testable import VersoApp

/// Real photos in a real folder, in the window of the app.
@Suite("Photos screen", .serialized)
@MainActor
struct PhotoScreenTests {
    private struct Archive {
        let folder: URL
        /// Where the core keeps its files.
        let support: URL
        let ruleID: String
        let daemon: DaemonController
        let controller: WebWindowController

        @MainActor var browser: PhotoBrowser { controller.browser }
        @MainActor var inspector: PhotoInspector { controller.inspector }
        @MainActor var names: [String] { browser.shownPaths.map { ($0 as NSString).lastPathComponent } }
        /// As Verso writes it: macOS has two names for its temporary folder.
        @MainActor func path(_ name: String) -> String {
            browser.shownPaths.first { $0.hasSuffix("/Archive/" + name) } ?? folder.path + "/" + name
        }
    }

    /// `withPage` also runs the web interface, which still shows the large view and the dialogs.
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
        let support = base.appendingPathComponent("Support")
        let daemon = DaemonController(directory: support)
        defer { daemon.shutdown() }
        await daemon.folders.change("setLanguage", ["language": "en"])
        // Verso would give its own names to the photos that arrive.
        await daemon.folders.change("setGlobalPause", ["paused": true])
        let id = try #require(await daemon.folders.add([folder]))
        let controller = WebWindowController(daemon: daemon)
        withPage ? controller.makeWindow() : controller.makeWindowWithoutPage()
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
        try await body(Archive(
            folder: URL(fileURLWithPath: root), support: support, ruleID: id, daemon: daemon, controller: controller
        ))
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
            @MainActor func allowed() -> [PhotoAction] { PhotoAction.allCases.filter { controller.canRun($0) } }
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

    @Test("The panel writes what the person types in the photos, then goes to the next one")
    func describesPhotos() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg"]) { archive in
            let browser = archive.browser, panel = archive.inspector
            let a = archive.path("a.jpg"), b = archive.path("b.jpg")
            browser.select([a])
            #expect(panel.single?.filePath == a)
            #expect(!panel.canApply)

            panel.typedDate = "yesterday evening"
            try await until { panel.readDate == .unreadable }
            #expect(!panel.canApply, "The rest would be saved without the date")
            panel.typedDate = "July 1978"
            try await until { panel.canApply }
            panel.typedPeople = "Rose, Paul"
            panel.typedCaption = "At the lake."
            await panel.apply(thenNext: true)
            let saved = try #require(MediaMetadataInspector.inspect(filePath: a))
            #expect(saved.captureDateRaw?.hasPrefix("1978:07") == true)
            #expect(saved.people == ["Rose", "Paul"])
            #expect(saved.caption == "At the lake.")
            #expect(browser.selection == [b])
            #expect(archive.controller.model.notice == "Saved in 1 photo.")
            #expect(archive.daemon.drafts.all.isEmpty)

            // An emptied field removes what the photo had. The others stay.
            browser.select([a])
            #expect(panel.typedCaption == "At the lake.")
            panel.typedCaption = ""
            await panel.apply(thenNext: false)
            try await until { browser.photo(a)?.caption == nil }
            #expect(browser.photo(a)?.people == ["Rose", "Paul"])

            browser.select([a, b])
            #expect(panel.people == .mixed(count: 1, of: 2))
            #expect(panel.typedPeople.isEmpty)
            panel.useLastSaved()
            #expect(panel.typedDate == "July 1978")
            panel.discard()
            #expect(panel.fields.isEmpty)
        }
    }

    @Test("A text that is not saved waits with its photos, also after the app closes")
    func keepsTexts() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg"]) { archive in
            let browser = archive.browser, panel = archive.inspector, drafts = archive.daemon.drafts
            let a = archive.path("a.jpg"), b = archive.path("b.jpg")
            browser.select([a])
            panel.typedCaption = "At the lake."
            // One more photo is chosen for the same text.
            browser.select([a, b])
            #expect(panel.typedCaption == "At the lake.")
            browser.select([archive.path("c.jpg")])
            #expect(panel.typedCaption.isEmpty)
            #expect(drafts.unsavedPaths == [a, b])

            browser.select([a])
            let waiting = try #require(panel.waitingGroup)
            panel.choose(waiting)
            #expect(browser.selection == [a, b])
            #expect(panel.typedCaption == "At the lake.")

            await archive.daemon.folders.change("renamePhoto", ["filePath": a, "name": "Rose"])
            let renamed = (a as NSString).deletingLastPathComponent + "/Rose.jpg"
            try await until { drafts.unsavedPaths == [renamed, b] }
            let later = PhotoDrafts(folders: archive.daemon.folders)
            await later.reload()
            #expect(later.all == drafts.all)
        }
    }

    @Test("The panel proposes the date printed on a photo, and remembers a refusal")
    func proposesDates() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let browser = archive.browser, panel = archive.inspector
            let a = archive.path("a.jpg")
            try TestPicture.write(TestPicture.printed("30 7 '95"), to: URL(fileURLWithPath: a))
            _ = try await archive.daemon.photoIndex.analyzeScans(
                ruleID: archive.ruleID, subfolder: nil, analyzeFirst: true
            )
            browser.select([a])
            try await until { panel.proposedDate != nil }
            let date = try #require(panel.proposedDate)
            #expect(date.source == .printed)
            #expect(date.dateText == "1995-07-30")
            panel.refuse(date.dismissKey)
            #expect(panel.proposedDate == nil)
            browser.select([archive.path("b.jpg")])
            browser.select([a])
            try await until { panel.isEventPlaceKnown }
            #expect(panel.suggestions.date == nil)
        }
    }

    @Test("The panel estimates when a photo was taken, and shows the photos that say so")
    func estimatesDates() async throws {
        try await withArchive(["B/a.jpg", "B/b.jpg", "B/c.jpg", "B/d.jpg"]) { archive in
            let panel = archive.inspector
            for (name, date) in [("B/a.jpg", "1974"), ("B/b.jpg", "1975"), ("B/c.jpg", "1976"), ("B/d.jpg", nil)] {
                let saved = await archive.daemon.photos.apply(ApplyMetadataBatchPayloadDTO(
                    filePaths: [archive.path(name)], patch: MediaMetadataPatch(dateText: date, people: ["Rose"]),
                    undoGroupID: nil
                ))
                #expect(saved.updatedCount == 1)
            }
            archive.browser.select([archive.path("B/d.jpg")])
            try await until { panel.estimate != nil }
            let estimate = try #require(panel.estimate)
            #expect(estimate.people.map(\.name) == ["Rose"])
            #expect(estimate.clues.contains { $0.kind == .people && $0.photoCount == 3 && !$0.proofs.isEmpty })
            let latest = try #require(estimate.period?.latestYear)

            panel.saveYear("setDeathYear", of: "Rose", 1975)
            try await until { panel.estimate?.people.first?.deathYear == 1975 }
            #expect(panel.estimate?.period.map { $0.latestYear < latest } == true)
        }
    }

    @Test("The same face in several photos gets its name once")
    func namesFaces() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg"]) { archive in
            let browser = archive.browser, faces = archive.inspector.faces
            var vector = [Float](repeating: 0.01, count: 512)
            vector[0] = 0.9
            let face = DetectedFace(
                x: 0.5, y: 0.4, width: 0.2, height: 0.2, embedding: Data(vector: FaceEmbeddingEngine.l2Normalize(vector))
            )
            let scan = ScanIntelligenceEngine.scan(TestPicture.grid(cell: 16), faceRotationDeg: 0)
            let photos = browser.shownPaths.compactMap(browser.photo)
            try SharedCore(directory: archive.support, language: "en").saveAnalyses(
                photos.map { PhotoAnalysis(photo: PhotoStamp($0), scan: scan, faces: [face]) }, model: PhotoIndexer.model
            )
            faces.read()
            try await until { faces.groups.count == 1 }
            let group = try #require(faces.groups.first)
            #expect(group.person == nil)
            #expect(group.faces.count == 3)
            faces.toggle(group)
            #expect(faces.checked.count == 3)
            #expect(!faces.canConfirm, "Nobody is named yet")
            faces.name = "Rose"
            await faces.confirm()
            try await until { photos.allSatisfy { browser.photo($0.filePath)?.faceRegions.map(\.name) == ["Rose"] } }
            try await until { faces.groups.isEmpty }
        }
    }

    @Test("The panel can be hidden, and never covers another screen")
    func hidesPanel() async throws {
        try await withArchive(["a.jpg"]) { archive in
            let controller = archive.controller
            let split = try #require(controller.window?.contentViewController as? NSSplitViewController)
            let item = try #require(split.splitViewItems.last)
            #expect(item.behavior == .inspector)
            let isVisible = controller.model.isInspectorVisible
            #expect(item.isCollapsed == !isVisible)
            controller.toggleInspector()
            #expect(controller.model.isInspectorVisible == !isVisible)
            try await until { item.isCollapsed == isVisible }
            controller.toggleInspector()
            controller.apply(try update(#"{ "activeTab": "overview" }"#))
            #expect(item.isCollapsed)
        }
    }

    @Test("The large view of the web interface shares the photos and the texts of the window")
    func worksWithPage() async throws {
        try await withArchive(["a.jpg", "b.jpg"], withPage: true) { archive in
            let controller = archive.controller, browser = archive.browser
            let page = try #require(controller.webView)
            let a = archive.path("a.jpg"), b = archive.path("b.jpg")
            browser.select([a])
            archive.inspector.typedCaption = "At the lake."
            #expect(try await !isTrue("document.querySelector('.studio-tile, .studio-editor-form')", in: page), "Only shown once")

            let grid = try #require(find(PhotoCollectionView.self, in: controller.window?.contentView))
            try press("4", in: grid)
            try await until { browser.photo(a)?.rating == 4 }
            try press(".", in: grid)
            try await until { browser.photo(a)?.rating == 5 && browser.counts.favorites == 1 }
            try await until { controller.model.notice != nil }

            try press(" ", in: grid)
            try await until { controller.model.isPhotoOpen }
            let caption = "[...document.querySelectorAll('textarea')].some((field) => field.value === 'At the lake.')"
            for _ in 0..<100 where try await !isTrue(caption, in: page) {
                try await Task.sleep(for: .milliseconds(50))
            }
            #expect(try await isTrue(caption, in: page))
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
