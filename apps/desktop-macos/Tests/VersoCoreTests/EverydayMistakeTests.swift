import AppKit
import Foundation
import Testing
@testable import VersoApp
@testable import VersoMetadata

/// Small surprises that a person could meet, with real photos in a real window.
@MainActor
@Suite("Everyday mistakes", .serialized)
struct EverydayMistakeTests {
    private struct NewAlbum: Encodable, Sendable {
        let name: String
        var filePaths: [String] = []
        var search: PhotoSearch?
    }

    @Test("The calendar writes the day that was clicked, everywhere in the world")
    func writesTheClickedDay() throws {
        for (name, hour) in [("Europe/Paris", 0), ("America/Toronto", 21), ("Pacific/Auckland", 9)] {
            let zone = try #require(TimeZone(identifier: name))
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = zone
            let day = try #require(calendar.date(from: DateComponents(year: 1978, month: 7, day: 21, hour: hour)))
            #expect(DayChooser.typed(day, in: zone) == "1978-07-21")
        }
    }

    @Test("A text for several photos stays theirs when one of them is clicked")
    func keepsTheTextOfAGroup() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg"]) { archive in
            let (browser, panel, drafts) = (archive.browser, archive.inspector, archive.daemon.drafts)
            let (a, b, c) = (archive.path("a.jpg"), archive.path("b.jpg"), archive.path("c.jpg"))
            browser.select([a, b])
            panel.typedCaption = "Chez grand-papa"
            // One more photo is still the same work.
            browser.select([a, b, c])
            #expect(panel.typedCaption == "Chez grand-papa")
            browser.select([a])
            #expect(panel.typedCaption.isEmpty)
            #expect(drafts.unsavedPaths == [a, b, c])
            browser.select([b])
            await archive.daemon.finishChanges()
            #expect(browser.photo(a)?.caption == nil)
        }
    }

    @Test("An action that changed nothing offers no undo")
    func offersNoUndoForNothing() async throws {
        try await withArchive(["a.jpg", "b.jpg", "B/c.jpg"]) { archive in
            let (controller, model) = (archive.controller, archive.controller.model)
            let (a, b, c) = (archive.path("a.jpg"), archive.path("b.jpg"), archive.path("B/c.jpg"))
            await archive.daemon.folders.change("createAlbum", NewAlbum(name: "Rose", filePaths: [a]))
            try await until { !model.albums.isEmpty }
            let album = try #require(model.albums.first)
            let subfolder = try #require(model.folders.first?.children.first)

            #expect(controller.dropPhotos([URL(fileURLWithPath: a)], on: album))
            try await until { model.notice == model.text.alreadyIn("Rose") }
            #expect(model.noticeAction == nil)
            #expect(controller.dropPhotos([URL(fileURLWithPath: c)], on: subfolder))
            try await until { model.notice == model.text.alreadyIn("B") }
            #expect(model.noticeAction == nil)

            // Only the photos that were not there count.
            #expect(controller.dropPhotos([a, b].map { URL(fileURLWithPath: $0) }, on: album))
            try await until { model.notice == model.text.addedNotice(1, "Rose") }
            #expect(model.noticeAction != nil)
            try await until { controller.steps.undo == .addToAlbum }
            #expect(model.noticeAction != nil)

            // Something newer happens: the button of the old notice would undo that.
            await controller.change("renameAlbum", ["albumID": album.id, "name": "Été"])
            try await until { model.noticeAction == nil }
        }
    }

    @Test("A photo that gets its new name does not take the choice back")
    func staysAtTheNextPhoto() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let browser = archive.browser
            let (photo, next) = (try #require(browser.photo(archive.path("a.jpg"))), archive.path("b.jpg"))
            browser.select([next])
            archive.controller.rename(photo, to: "Rose")
            try await until { archive.controller.model.notice == archive.controller.model.text.photoRenamed }
            try await until { archive.names == ["b.jpg", "Rose.jpg"] }
            #expect(browser.selection == [next])
        }
    }

    @Test("A problem has the title of its own action")
    func namesTheRightAction() async throws {
        try await withArchive(["a.jpg", "B/c.jpg"]) { archive in
            let controller = archive.controller
            let photo = try #require(archive.browser.photo(archive.path("a.jpg")))
            controller.rename(photo, to: "Rose")
            try await until { archive.names.contains("Rose.jpg") }
            controller.organize.open(archive.ruleID, nil)
            try await until { controller.organize.folder != nil }
            controller.organize.createSubfolder("B")
            try await until { controller.window?.attachedSheet != nil }
            let texts = labels(in: controller.window?.attachedSheet?.contentView)
            #expect(texts.contains { $0.contains("already exists") })
            #expect(!texts.contains(controller.model.text.failed("renamePhoto")))
        }
    }

    private func labels(in view: NSView?) -> [String] {
        guard let view else { return [] }
        return [(view as? NSTextField)?.stringValue].compactMap { $0 } + view.subviews.flatMap(labels)
    }

    @Test("A smart album can look for something else, or come back to its search")
    func changesASmartAlbum() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg"]) { archive in
            let (browser, controller) = (archive.browser, archive.controller)
            for (name, caption) in [("a.jpg", "Lac"), ("b.jpg", "Jardin")] {
                _ = await archive.daemon.photos.apply(ApplyMetadataBatchPayloadDTO(
                    filePaths: [archive.path(name)], patch: MediaMetadataPatch(caption: caption), undoGroupID: nil
                ))
            }
            await archive.daemon.folders.change("createAlbum", NewAlbum(name: "Lac", search: PhotoSearch(text: "lac")))
            try await until { !controller.model.albums.isEmpty }
            controller.selectFolder(try #require(controller.model.albums.first).id)
            try await until { archive.names == ["a.jpg"] }
            #expect(!browser.isOtherSearch)

            browser.clearSearch()
            try await until { archive.names.count == 3 }
            #expect(browser.isOtherSearch)
            browser.restoreSearch()
            try await until { archive.names == ["a.jpg"] }

            browser.look(for: "jardin")
            await browser.updateAlbum()
            try await until { !browser.isOtherSearch && archive.names == ["b.jpg"] }
            try await until { controller.steps.undo == .changeAlbumSearch }
        }
    }

    @Test("Names of a camera stay where they are until the person decides")
    func leavesCameraNames() async throws {
        try await withArchive(["IMG_0412.jpg", "B/c.jpg"]) { archive in
            let inbox = try #require(try await InboxModel.open(archive.ruleID, daemon: archive.daemon))
            let choice = try #require(inbox.choices.values.first)
            #expect(choice.target == .stay && !choice.isRemembered && choice.newName.isEmpty)
        }
    }

    @Test("Says which chosen files an action leaves out")
    func saysWhatIsLeftOut() async throws {
        try await withArchive(["a.jpg"]) { archive in
            let text = AppText(language: "fr")
            let video = archive.folder.appendingPathComponent("noel.mov")
            try Data("movie".utf8).write(to: video)
            let film = try #require(MediaMetadataInspector.fastSummary(fileURL: video, relativeFolder: ""))
            #expect(text.leftOut([film]) == "1 vidéo est laissée de côté.")
            #expect(text.leftOut([]) == nil)
        }
    }
}
