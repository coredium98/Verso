import AppKit
import Foundation
import Testing
@testable import VersoMetadata
@testable import VersoApp

/// Real photos in a real folder, in the window of the app.
@Suite("Photos screen", .serialized)
@MainActor
struct PhotoScreenTests {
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

            @MainActor func headings() -> [String] { list.tableColumns.prefix(3).map(\.title) }
            await archive.daemon.folders.change("setLanguage", ["language": "fr"])
            #expect(headings() == ["Nom", "Date", "Lieu"])
            await archive.daemon.folders.change("setLanguage", ["language": "en"])
            #expect(headings() == ["Name", "Date", "Place"])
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
            #expect(allowed() == PhotoAction.allCases.filter { ![.removeFromAlbum, .changePerson].contains($0) })
            let menu = controller.photoMenu.contextMenu()
            #expect(menu.items.first?.title == "Open Large")
            #expect(!menu.items.contains { $0.title == "Remove from Album" })

            grid.copy(nil)
            let copied = NSPasteboard.general.readObjects(forClasses: [NSURL.self]) as? [URL]
            #expect(copied?.map(\.lastPathComponent) == ["b.jpg"])

            // What another app receives when the photo is dragged to it.
            let dragged = grid.delegate?.collectionView?(grid, pasteboardWriterForItemAt: IndexPath(item: 1, section: 0))
            #expect((dragged as? NSURL)?.path == archive.path("b.jpg"))

            // The next photo is chosen after a saved date.
            browser.selectWhenListed([archive.path("c.jpg")])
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
            await archive.daemon.folders.change("createAlbum", NewAlbum(name: "Rose", filePaths: []))
            try await until { !controller.model.albums.isEmpty }
            let album = try #require(controller.model.albums.first)
            let subfolder = try #require(controller.model.folders.first?.children.first)
            let photo = URL(fileURLWithPath: archive.path("a.jpg"))

            #expect(!controller.dropPhotos([URL(fileURLWithPath: "/elsewhere/z.jpg")], on: album))
            #expect(controller.dropPhotos([photo], on: album))
            controller.selectFolder(album.id)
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
            // The new name is known before the photos are listed again, and while the window still waits for an answer about the old names.
            browser.sort(by: .name, isDescending: true)
            browser.selectWhenListed([new])
            try await until { browser.selection == [new] }
            #expect(archive.names == ["Rose.jpg", "b.jpg"])

            browser.selectWhenListed(["/gone.jpg"])
            try await until { browser.selection.isEmpty && browser.awaited.isEmpty }
        }
    }

    @Test("The search is always there: in the overview, it opens the photos that it finds")
    func showsPhotoTools() async throws {
        try await withArchive(["a.jpg"]) { archive in
            let controller = archive.controller
            let screen = try #require(find(PhotoCollectionView.self, in: controller.window?.contentView))
            #expect(!screen.isHiddenOrHasHiddenAncestor)
            @MainActor func search() -> NSToolbarItem? {
                controller.window?.toolbar?.items.first { $0 is NSSearchToolbarItem }
            }
            if #available(macOS 15, *) { #expect(search()?.isHidden == false) }
            controller.selectTab(.overview)
            #expect(screen.isHiddenOrHasHiddenAncestor)
            if #available(macOS 15, *) { #expect(search()?.isHidden == false) }
            let field = try #require((search() as? NSSearchToolbarItem)?.searchField)
            field.stringValue = "a"
            field.delegate?.controlTextDidChange?(Notification(name: NSControl.textDidChangeNotification, object: field))
            #expect(controller.model.screen == .photos && archive.browser.search.isActive)
            #expect(field.stringValue == "a", "The first letter stays in the field")
        }
    }

    @Test("One photo is saved without a button, and a date that Verso cannot read stays in its field")
    func describesPhotos() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg"]) { archive in
            let browser = archive.browser, panel = archive.inspector
            let a = archive.path("a.jpg"), b = archive.path("b.jpg")
            browser.select([a])
            #expect(panel.single?.filePath == a)
            #expect(!panel.canApply)

            panel.typedDate = "yesterday evening"
            panel.typedCaption = "At the lake."
            await panel.finishSaving()
            #expect(MediaMetadataInspector.inspect(filePath: a)?.caption == "At the lake.")
            #expect(panel.typedDate == "yesterday evening" && panel.readDate == .unreadable)

            panel.typedDate = "July 1978"
            panel.typedPeople = "Rose, Paul"
            panel.goToNext()
            #expect(browser.selection == [b])
            try await until { archive.daemon.drafts.all.isEmpty }
            let saved = try #require(MediaMetadataInspector.inspect(filePath: a))
            #expect(saved.captureDateRaw?.hasPrefix("1978:07") == true)
            #expect(saved.people == ["Rose", "Paul"])
            #expect(saved.caption == "At the lake.")
            #expect(archive.controller.model.notice == "Saved in 1 photo.")

            // The field shows what the photo has.
            browser.select([a])
            try await until { panel.typedDate.contains("1978") }

            // An emptied field removes what the photo had. The others stay.
            browser.select([a])
            #expect(panel.typedCaption == "At the lake.")
            panel.typedCaption = ""
            await panel.apply()
            try await until { browser.photo(a)?.caption == nil }
            #expect(browser.photo(a)?.people == ["Rose", "Paul"])

            browser.select([a, b])
            #expect(panel.people == .mixed(count: 1, of: 2))
            #expect(panel.typedPeople.isEmpty)
            panel.useLastSaved()
            #expect(panel.typedDate == "July 1978")
            panel.discard()
            #expect(panel.fields.isEmpty)

            // Each field is saved when it is left. The next photo takes both.
            browser.select([a])
            panel.typedDate = "August 1979"
            await panel.finishSaving()
            panel.typedPlace = "Magog"
            await panel.finishSaving()
            browser.select([b])
            panel.useLastSaved()
            #expect(panel.typedDate == "August 1979" && panel.typedPlace == "Magog")
            await panel.finishSaving()
            let next = try #require(MediaMetadataInspector.inspect(filePath: b))
            #expect(next.captureDateRaw?.hasPrefix("1979:08") == true && next.city == "Magog")
        }
    }

    @Test("Names typed for several photos are added, and another town takes the venue away")
    func keepsWhatPhotosAlreadySay() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let (browser, inspector) = (archive.browser, archive.inspector)
            @MainActor func details(_ name: String) -> MediaMetadataSummary? { browser.photo(archive.path(name)) }
            @MainActor func save(_ people: [String]?, _ place: PlaceSuggestion?, in name: String) async {
                var patch = MediaMetadataPatch(people: people)
                if let place { (patch.city, patch.sublocation) = (place.city, place.sublocation) }
                await inspector.editor.save(patch, in: [archive.path(name)]) { $0.savedNotice($1) }
            }
            func town(_ city: String, _ venue: String?) -> PlaceSuggestion {
                PlaceSuggestion(
                    id: city, label: city, city: city, state: "", country: "", sublocation: venue,
                    latitude: nil, longitude: nil, source: .local
                )
            }
            await save(["Paul"], town("Paris", "Louvre"), in: "a.jpg")
            await save(["Rose"], nil, in: "b.jpg")
            try await until { details("a.jpg")?.people == ["Paul"] && details("b.jpg")?.people == ["Rose"] }

            browser.select([archive.path("a.jpg"), archive.path("b.jpg")])
            try await until { inspector.photos.count == 2 }
            inspector.typedPeople = "Marie"
            inspector.choose(town("Montréal", nil))
            await inspector.apply()
            try await until { details("a.jpg")?.people == ["Paul", "Marie"] }
            #expect(details("b.jpg")?.people == ["Rose", "Marie"])
            #expect(details("a.jpg")?.city == "Montréal")
            #expect(details("a.jpg")?.sublocation?.isEmpty != false)
        }
    }

    @Test("The text of a place only leaves the Mac when the person asks")
    func findsPlacesOnTheMac() async throws {
        try await withArchive(["a.jpg"]) { archive in
            let panel = archive.inspector
            archive.browser.select([archive.path("a.jpg")])
            panel.typedPlace = "Mo"
            try await until { panel.places.found.contains { $0.city == "Montréal" } }
            #expect(panel.places.online == .unavailable)
            panel.typedPlace = "Montr"
            try await until { panel.places.found.contains { $0.city == "Montréal" } }
            #expect(panel.places.online == .available)
            #expect(panel.places.found.allSatisfy { $0.source == .local })
            panel.choose(try #require(panel.places.found.first))
            #expect(panel.places.online == .unavailable && panel.fields.place?.chosen != nil)
        }
    }

    @Test("A story completes what the photo already says, and never replaces it alone")
    func storyCompletesThePhoto() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let panel = archive.inspector
            archive.browser.select([archive.path("a.jpg")])
            panel.typedCaption = "Christmas at Mamie's"
            panel.typedPeople = "Rose"
            panel.typedDate = "1985"
            try await until { panel.canApply }
            await panel.apply()
            try await until { panel.caption.only == "Christmas at Mamie's" && panel.fields.isEmpty }

            panel.recorder.onStory("It was July 1978 in Montréal with Paul", false)
            try await until { !panel.storyChoices.isEmpty }
            let completed = "Christmas at Mamie's. It was July 1978 in Montréal with Paul"
            #expect(panel.typedCaption == completed)
            #expect(panel.typedPeople == "Rose, Paul")
            #expect(panel.fields.place?.chosen?.city == "Montréal", "The photo had no place")
            #expect(panel.fields.date == nil && panel.storyChoices.date == "July 1978")

            panel.typedDate = "5 7 94"
            try await until { if case .unclear = panel.dates.answer { true } else { false } }
            guard case let .unclear(readings) = panel.dates.answer else { return }
            #expect(readings.map(\.displayLabel) == ["July 5, 1994", "May 7, 1994"] && !panel.dates.answer.canSave)

            panel.useStoryDate()
            #expect(panel.typedDate == "July 1978" && panel.storyChoices.date == nil)
            panel.keepCaptionFromBefore()
            #expect(panel.typedCaption == "Christmas at Mamie's" && panel.fields.caption == nil)

            // A photo that says nothing takes the whole story, without any question.
            archive.browser.select([archive.path("b.jpg")])
            #expect(panel.storyChoices.isEmpty)
            panel.recorder.onStory("July 1978 in Montréal with Paul", false)
            try await until { !panel.typedCaption.isEmpty }
            #expect(panel.typedDate == "July 1978" && panel.typedPeople == "Paul")
            #expect(panel.storyChoices.isEmpty)
        }
    }

    @Test("A photo can only be described once its model is there")
    func asksForTheModelBeforeDescribing() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let panel = archive.inspector, describer = archive.daemon.describer
            try await until { describer.status != nil }
            let status = try #require(describer.status)
            #expect(status.isAvailable, "The program that runs the model comes with Verso")
            #expect(!status.isInstalled && !status.isDownloading && status.downloadedBytes == 0)
            #expect(status.sizeBytes > 3_000_000_000 && describer.problem == nil)

            archive.browser.select([archive.path("a.jpg"), archive.path("b.jpg")])
            #expect(!panel.canDescribe)
            archive.browser.select([archive.path("a.jpg")])
            try await until { panel.canDescribe }
            panel.describe()
            #expect(panel.description == .working)
            try await until { panel.description == nil }
            #expect(panel.typedCaption.isEmpty)

            panel.useDescription("Two children in the snow.")
            await panel.finishSaving()
            #expect(panel.typedCaption == "Two children in the snow." && !panel.canApply)
            #expect(MediaMetadataInspector.inspect(filePath: archive.path("a.jpg"))?.caption == "Two children in the snow.")
        }
    }

    @Test("A text that is not saved waits with its photos, also after the app closes")
    func keepsTexts() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg"]) { archive in
            let browser = archive.browser, panel = archive.inspector, drafts = archive.daemon.drafts
            let a = archive.path("a.jpg"), b = archive.path("b.jpg")
            browser.select([a, b])
            panel.typedCaption = "At the lake."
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
            #expect(drafts.unsavedPaths == [renamed, b], "Says where the text went")
            let later = PhotoDrafts(folders: archive.daemon.folders)
            await later.reload()
            #expect(later.all == drafts.all)
        }
    }

    @Test("A text typed for several photos stays theirs when the list is read in the middle of a rename")
    func keepsGroupTexts() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let browser = archive.browser, panel = archive.inspector, folders = archive.daemon.folders
            let a = archive.path("a.jpg"), b = archive.path("b.jpg")
            browser.select([a, b])
            panel.typedCaption = "At the lake."
            let names = String(decoding: try JSONEncoder().encode(["filePath": a, "name": "Rose"]), as: UTF8.self)
            _ = try await folders.forward("renamePhoto", payload: names)
            // The order is asked again before the app learns the new name.
            browser.sort(by: .name, isDescending: true)
            try await until { browser.selection == [b] }
            folders.pushSnapshot()
            let renamed = (a as NSString).deletingLastPathComponent + "/Rose.jpg"
            try await until { archive.daemon.drafts.unsavedPaths == [renamed, b] }
            #expect(panel.fields.isEmpty)
            #expect(panel.waitingGroup?.fields.caption == "At the lake.")
        }
    }

    @Test("The panel proposes the date printed on a photo, and remembers a refusal")
    func proposesDates() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let browser = archive.browser, panel = archive.inspector
            let a = archive.path("a.jpg")
            try TestPicture.write(TestPicture.printed("30 7 '95"), to: URL(fileURLWithPath: a))
            _ = try await archive.daemon.photoIndex.analyzePeople(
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

            // Refused by mistake: the message takes it back.
            let controller = archive.controller
            try await until { controller.model.notice == "Noted." && controller.model.noticeAction != nil }
            controller.undo()
            try await until { panel.proposedDate?.dateText == "1995-07-30" }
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
            let core = SharedCore(directory: archive.support, language: "en")
            try core.saveAnalyses(
                photos.map { PhotoAnalysis(photo: PhotoStamp($0), scan: scan, faces: [face]) }, model: PhotoIndexer.model
            )
            browser.select([photos[0].filePath])
            try await until { archive.inspector.portraits.count == 1 }
            #expect(archive.inspector.portraits[0].name.isEmpty, "The panel shows who waits for a name")
            faces.read()
            try await until { faces.groups.count == 1 }
            let group = try #require(faces.groups.first)
            #expect(group.personName == nil)
            #expect(group.faces.count == 3)
            // The list "To do" compares them with the same model.
            struct Todo: Decodable { let faces: [FaceGroup] }
            let request = #"{ "ruleID": "\#(archive.ruleID)", "kept": ["faces"] }"#.data(using: .utf8)
            let question = try JSONDecoder().decode(FolderTodoRequest.self, from: try #require(request))
            let todo = try await archive.daemon.exports.findFolderTodo(question)
            #expect(try JSONDecoder().decode(Todo.self, from: Data(todo.text.utf8)).faces == [group])
            faces.toggle(group)
            #expect(faces.checked.count == 3)
            #expect(!faces.canConfirm, "Nobody is named yet")
            faces.name = "Rose"
            // The analysis finds a better face while the person types.
            let better = DetectedFace(x: 0.5, y: 0.4, width: 0.4, height: 0.4, embedding: face.embedding)
            try core.saveAnalyses(
                [PhotoAnalysis(photo: PhotoStamp(photos[1]), scan: scan, faces: [better])], model: PhotoIndexer.model
            )
            faces.read()
            try await until { faces.groups.first?.faces.contains { $0.faceRegion.width > 0.3 } == true }
            #expect(faces.open != nil && faces.name == "Rose", "The name stays on the screen")
            #expect(faces.checked.count == 3)
            await faces.confirm()
            try await until { photos.allSatisfy { browser.photo($0.filePath)?.faceRegions.map(\.name) == ["Rose"] } }
            try await until { faces.groups.isEmpty }
            try await until { archive.inspector.portraits.map(\.name) == ["Rose"] }

            // Rose is Julie. Her photos are on the page of Julie, and nobody is left on the page of Rose.
            archive.controller.selectTab(.overview)
            archive.controller.open(.person("Rose"))
            try await until { browser.shownPaths.count == 3 }
            #expect(archive.controller.model.openPerson == "Rose")
            browser.select([photos[0].filePath])
            #expect(archive.controller.canRun(.changePerson))
            await archive.controller.changePerson("Rose", to: "Julie", in: browser.shownPaths)
            try await until { photos.allSatisfy { browser.photo($0.filePath)?.faceRegions.map(\.name) == ["Julie"] } }
            #expect(photos.allSatisfy { browser.photo($0.filePath)?.people == ["Julie"] })
            #expect(archive.controller.model.openPerson == "Julie")
            try await until { browser.shownPaths.count == 3 }

            // It was Rose after all: the page follows.
            archive.controller.undo()
            try await until { archive.controller.model.openPerson == "Rose" && browser.shownPaths.count == 3 }
        }
    }

    @Test("An edit stays when an older reading of the folder ends after it")
    func keepsEdits() async throws {
        try await withArchive(["a.jpg"]) { archive in
            let browser = archive.browser, path = archive.path("a.jpg")
            try await until { browser.photo(path)?.metadataLoaded == true }
            let before = try #require(browser.photo(path))
            browser.select([path])
            archive.inspector.toggleFavorite()
            try await until { browser.photo(path)?.rating == 5 }

            archive.daemon.photos.batches.send(
                MediaMetadataBatchEventDTO(ruleID: archive.ruleID, items: [before], isComplete: true)
            )
            #expect(browser.photo(path)?.rating == 5)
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
            controller.selectTab(.overview)
            #expect(item.isCollapsed)
        }
    }

    @Test("A photo opens in large in the place of the others, with its panel beside it")
    func opensLarge() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg"]) { archive in
            let controller = archive.controller, browser = archive.browser
            let window = try #require(controller.window)
            let grid = try #require(find(PhotoCollectionView.self, in: window.contentView))
            let stage = try #require(find(PhotoStage.self, in: window.contentView))
            let back = { window.toolbar?.items.first { $0.itemIdentifier.rawValue == "back" } }
            let folderTitle = window.title
            #expect(stage.isHiddenOrHasHiddenAncestor)
            #expect(back()?.isNavigational == true)

            window.makeFirstResponder(grid)
            browser.select([archive.path("b.jpg"), archive.path("a.jpg")])
            try press(" ", in: grid)
            #expect(browser.largePhoto?.filename == "a.jpg")
            #expect(browser.selection.count == 1, "Only the photo on the screen can be changed")
            #expect(grid.isHiddenOrHasHiddenAncestor && !stage.isHiddenOrHasHiddenAncestor)
            #expect(window.firstResponder === stage)
            #expect(window.title == "a.jpg")
            #expect(archive.inspector.single?.filename == "a.jpg")
            try await until { stage.hasPicture }

            let right = String(UnicodeScalar(NSRightArrowFunctionKey)!)
            let left = String(UnicodeScalar(NSLeftArrowFunctionKey)!)
            try press(left, in: stage)
            #expect(browser.largePhoto?.filename == "a.jpg", "Nothing comes before the first one")
            try press(right, in: stage)
            #expect(browser.selection == [archive.path("b.jpg")])
            #expect(stage.accessibilityLabel()?.contains("b.jpg") == true)

            // The stars and the zoom share the key 0.
            try press("4", in: stage)
            try await until { browser.largePhoto?.rating == 4 }
            controller.resizePictures(larger: true)
            stage.zoom(to: 2)
            #expect(stage.zoom == 2)
            try press("0", in: stage)
            #expect(stage.zoom == 1)
            #expect(browser.largePhoto?.rating == 4)

            try press("\u{1b}", in: stage)
            #expect(!browser.isLarge)
            #expect(browser.selection == [archive.path("b.jpg")])
            #expect(window.firstResponder === grid)
            #expect(window.title == folderTitle)

            controller.run(.open)
            controller.find()
            #expect(!browser.isLarge, "A search shows its photos")
        }
    }

    @Test("An open photo has its own toolbar, where each tool is an icon")
    func showsPhotoToolbar() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let controller = archive.controller, browser = archive.browser
            let window = try #require(controller.window)
            let folderItems = window.toolbar?.items.map(\.itemIdentifier)
            browser.select([archive.path("a.jpg")])
            controller.run(.open)

            @MainActor func item(_ action: PhotoAction) -> NSToolbarItem? {
                window.toolbar?.items.first { $0.itemIdentifier.rawValue == "photo.\(action.rawValue)" }
            }
            @MainActor func press(_ action: PhotoAction) throws {
                let button = try #require(item(action))
                #expect(NSApp.sendAction(try #require(button.action), to: button.target, from: button))
            }
            for tool in PhotoAction.tools {
                #expect(item(tool)?.image != nil && item(tool)?.toolTip?.isEmpty == false)
            }
            #expect(window.toolbar?.items.contains { $0.itemIdentifier.rawValue == "tabs" } == false)

            try press(.toggleFavorite)
            try await until { browser.largePhoto?.rating == 5 }
            try await until { item(.toggleFavorite)?.toolTip == controller.model.text.removeFavorite }
            try await until { controller.canPress(.rotateLeft) }
            @MainActor func bytes(_ name: String) -> Data? { FileManager.default.contents(atPath: archive.path(name)) }
            let before = bytes("a.jpg"), other = bytes("b.jpg")
            try press(.rotateLeft)
            try await until { bytes("a.jpg") != before }
            #expect(bytes("b.jpg") == other)

            browser.enlarge(false)
            #expect(window.toolbar?.items.map(\.itemIdentifier) == folderItems)
        }
    }

    @Test("The open photo stays when it leaves the filter, and another one takes its place when it is moved")
    func keepsOpenPhoto() async throws {
        try await withArchive(["B/1.jpg", "B/2.jpg", "B/3.jpg"]) { archive in
            let controller = archive.controller, browser = archive.browser
            controller.selectFolder("\(archive.ruleID)/B")
            try await until { archive.names == ["1.jpg", "2.jpg", "3.jpg"] }
            browser.filter(by: .missingDate)
            let first = archive.path("B/1.jpg"), second = archive.path("B/2.jpg")
            browser.select([second])
            controller.run(.open)

            archive.inspector.typedDate = "1985"
            try await until { archive.inspector.canApply }
            await archive.inspector.apply()
            try await until { browser.counts.missingDate == 2 }
            #expect(browser.largePhoto?.filePath == second)
            #expect(archive.names == ["1.jpg", "2.jpg", "3.jpg"])
            browser.enlarge(false)
            try await until { archive.names == ["1.jpg", "3.jpg"] }

            struct Move: Encodable, Sendable {
                let ruleID: String
                let filePaths: [String]
                let relativePath: String
            }
            browser.select([first])
            controller.run(.open)
            await archive.daemon.folders.change(
                "movePhotos", Move(ruleID: archive.ruleID, filePaths: [first], relativePath: "")
            )
            try await until { browser.largePhoto?.filename == "3.jpg" }
            controller.selectFolder(archive.ruleID)
            #expect(!browser.isLarge)
        }
    }

    @Test("An enlarged photo is read again with more details")
    func sharpensPicture() async throws {
        try await withArchive(["scan.jpg"], picture: TestPicture.stripes(width: 6000)) { archive in
            let stage = try #require(find(PhotoStage.self, in: archive.controller.window?.contentView))
            archive.browser.select([archive.path("scan.jpg")])
            archive.controller.run(.open)
            try await until { stage.shownPixels >= 1200 }
            let pixels = stage.shownPixels
            #expect(pixels < 4000)
            stage.zoom(to: stage.largestZoom)
            try await until { stage.shownPixels == 6000 }
            #expect(stage.zoom == stage.largestZoom, "The picture changes without moving")
        }
    }

    @Test("A photo opened before its size is read can be enlarged as far as the others", .timeLimit(.minutes(1)))
    func sharpensNewPhoto() async throws {
        try await withArchive(["a.jpg"]) { archive in
            let browser = archive.browser
            let stage = try #require(find(PhotoStage.self, in: archive.controller.window?.contentView))
            for number in 1...3 {
                let url = archive.folder.appendingPathComponent("scan\(number).jpg")
                try TestPicture.write(TestPicture.stripes(width: 6000), to: url)
                browser.reload()
                // Not `until`: the size is read right after the name.
                while !archive.names.contains(url.lastPathComponent) { await Task.yield() }
                browser.select([archive.path(url.lastPathComponent)])
                browser.enlarge(true)
                try await until { stage.shownPixels >= 1200 }
                stage.zoom(to: stage.largestZoom)
                try await until { stage.shownPixels == 6000 }
                browser.enlarge(false)
            }
        }
    }

    @Test("The slideshow goes from picture to picture, without the panel")
    func playsSlideshow() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let controller = archive.controller, browser = archive.browser
            let split = try #require(controller.window?.contentViewController as? NSSplitViewController)
            let panel = try #require(split.splitViewItems.last)
            let wasHidden = panel.isCollapsed
            controller.toggleSlideshow()
            let large = try #require(controller.largePhoto)
            #expect(large.state.isPlaying)
            #expect(browser.largePhoto?.filename == "a.jpg")
            #expect(panel.isCollapsed)
            try await until { browser.largePhoto?.filename == "b.jpg" }
            browser.showNextPicture()
            #expect(browser.largePhoto?.filename == "a.jpg", "The first one comes back after the last one")

            try press("\u{1b}", in: large.stage)
            #expect(!large.state.isPlaying)
            #expect(browser.isLarge, "The photo stays open")
            #expect(panel.isCollapsed == wasHidden)
        }
    }

    @Test("The keys give stars to the photo of the window")
    func ratesWithKeys() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let controller = archive.controller, browser = archive.browser
            let a = archive.path("a.jpg")
            browser.select([a])
            let grid = try #require(find(PhotoCollectionView.self, in: controller.window?.contentView))
            try press("4", in: grid)
            try await until { browser.photo(a)?.rating == 4 }
            try press(".", in: grid)
            try await until { browser.photo(a)?.rating == 5 && browser.counts.favorites == 1 }
            try await until { controller.model.notice != nil }

            try press(" ", in: grid)
            browser.step(1)
            #expect(browser.selection == [archive.path("b.jpg")])
        }
    }
}
