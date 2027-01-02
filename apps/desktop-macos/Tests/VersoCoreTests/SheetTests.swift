import AppKit
import Foundation
import Testing
@testable import VersoMetadata
@testable import VersoApp

/// The sheets of the window, on real files. The shared core previews, renames, crops and writes.
@Suite("Sheets of the window", .serialized)
@MainActor
struct SheetTests {
    private func files(in folder: URL) throws -> [String] {
        try FileManager.default.subpathsOfDirectory(atPath: folder.path)
            .filter { $0.hasSuffix(".jpg") }
            .map(\.precomposedStringWithCanonicalMapping)
            .sorted()
    }

    @Test("Every action that asks something opens its sheet, and Cancel closes it")
    func opensSheets() async throws {
        let actions: [PhotoAction] = [
            .addToAlbum, .sendToApplePhotos, .askFamily, .export, .rename, .move, .crop, .tagFaces, .restoreColors,
        ]
        try await withArchive(["a.jpg", "B/b.jpg"]) { archive in
            let window = try #require(archive.controller.window)
            let content = try #require(archive.controller.content)
            archive.browser.select([archive.path("a.jpg")])
            for action in actions {
                archive.controller.run(action)
                try await until { window.attachedSheet != nil }
                let sheet = try #require(window.attachedSheet, "\(action)")
                // Some versions of macOS give the size a moment after the sheet.
                try await until { sheet.frame.width > 300 && sheet.frame.height > 100 }
                #expect(!archive.controller.canRun(.move), "The menus must not act behind a sheet")
                content.presentedViewControllers?.forEach(content.dismiss)
                try await until { window.attachedSheet == nil }
            }
            #expect(try files(in: archive.folder) == ["B/b.jpg", "a.jpg"])
        }
    }

    @Test("A renamed photo stays chosen, also when its name comes back")
    func renamesPhoto() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let (controller, browser) = (archive.controller, archive.browser)
            browser.select([archive.path("a.jpg")])
            controller.run(.rename)
            try await until { controller.window?.attachedSheet?.firstResponder is NSTextView }
            let sheet = try #require(controller.window?.attachedSheet)
            let field = try #require(sheet.firstResponder as? NSTextView)
            field.selectAll(nil)
            field.insertText("Rose", replacementRange: NSRange(location: NSNotFound, length: 0))
            let enter = try #require(NSEvent.keyEvent(
                with: .keyDown, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                windowNumber: sheet.windowNumber, context: nil, characters: "\r", charactersIgnoringModifiers: "\r",
                isARepeat: false, keyCode: 36
            ))
            // The button follows the text at the next turn of the main loop.
            try await until { sheet.performKeyEquivalent(with: enter) }
            try await until { browser.selectedPhotos.map(\.filename) == ["Rose.jpg"] }
            #expect(archive.names == ["b.jpg", "Rose.jpg"])
            try await until { controller.window?.attachedSheet == nil }
            controller.undo()
            try await until { browser.selectedPhotos.map(\.filename) == ["a.jpg"] }
            #expect(archive.names == ["a.jpg", "b.jpg"])
        }
    }

    @Test("What was undone can be done again, until something new is done")
    func redoes() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let (controller, browser, daemon) = (archive.controller, archive.browser, archive.daemon)
            @MainActor func rename(_ photo: String, _ name: String) async throws {
                _ = try await daemon.change("renamePhoto", ["filePath": archive.path(photo), "name": name])
                try await until { archive.names.contains(name + ".jpg") }
            }
            @MainActor func stars(_ name: String) -> Int? { browser.photo(archive.path(name))?.rating }

            try await rename("a.jpg", "Rose")
            browser.select([archive.path("Rose.jpg")])
            controller.inspector.rate(3)
            try await until { stars("Rose.jpg") == 3 }
            #expect(controller.steps.redo == nil)

            controller.undo()
            try await until { stars("Rose.jpg") ?? 0 == 0 && controller.steps.redo != nil }
            // The list shows the old name, and is read once more before the photo is chosen under it.
            var isQuick = false
            let quickly = browser.changes.add { _ in
                guard !isQuick, archive.names == ["a.jpg", "b.jpg"] else { return }
                isQuick = true
                browser.reload()
                controller.redo()
            }
            controller.undo()
            try await until { isQuick && controller.steps.redo == .details }
            quickly.cancel()
            try await until { browser.selectedPhotos.map(\.filename) == ["Rose.jpg"] }
            controller.undo()
            try await until { archive.names == ["a.jpg", "b.jpg"] && controller.steps.undo == nil }
            controller.redo()
            try await until { browser.selectedPhotos.map(\.filename) == ["Rose.jpg"] }
            try await until { controller.steps.redo != nil }
            controller.redo()
            try await until { stars("Rose.jpg") == 3 && controller.steps.redo == nil }

            controller.undo()
            try await until { controller.steps.redo != nil }
            try await rename("b.jpg", "Paul")
            try await until { controller.steps.redo == nil }
        }
    }

    @Test("The Edit menu names the action that it undoes, albums included")
    func namesWhatIsUndone() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let (controller, daemon) = (archive.controller, archive.daemon)
            archive.browser.select([archive.path("a.jpg")])
            archive.inspector.rate(3)
            try await until { controller.steps.undo == .details }
            _ = try await daemon.change(
                "createAlbum", AlbumRequest(name: "Été", filePaths: [archive.path("a.jpg")])
            )
            try await until { controller.steps.undo == .createAlbum }
            #expect(AppText(language: "fr").undo(controller.steps.undo) == "Annuler la création de l’album")

            controller.undo()
            try await until { controller.library?.albums.isEmpty == true && controller.steps.undo == .details }
            #expect(archive.browser.photo(archive.path("a.jpg"))?.rating == 3)
            controller.redo()
            try await until { controller.library?.albums.map(\.name) == ["Été"] }
        }
    }

    private struct AlbumRequest: Encodable {
        let name: String
        let filePaths: [String]
    }

    @Test("A photo that is no longer a favorite has its stars again")
    func givesStarsBack() async throws {
        try await withArchive(["a.jpg"]) { archive in
            @MainActor func stars() -> Int? { archive.browser.photo(archive.path("a.jpg"))?.rating }
            archive.browser.select([archive.path("a.jpg")])
            archive.inspector.rate(2)
            try await until { stars() == 2 }
            archive.controller.run(.toggleFavorite)
            try await until { stars() == 5 && archive.controller.areFavorites }
            archive.controller.run(.toggleFavorite)
            try await until { stars() == 2 }
        }
    }

    @Test("Puts the names of a folder in order in one sheet, and one undo at a time brings them back")
    func tidiesNames() async throws {
        try await withArchive(["lake/ a  b.jpg", "lake/c.jpg"]) { archive in
            let place = FolderTidy.Place(ruleID: archive.ruleID)
            let tidy = try await FolderTidy.find(
                FolderTidy.Task.allCases, in: place, folders: archive.daemon.folders
            )
            #expect(tidy.spaces?.categories.map(\.kind) == [.leading, .doubleSpaces])
            #expect(tidy.capitals?.totalFolders == 1)
            #expect(tidy.numbers?.totalFiles == 2)

            var choice = tidy.everything
            choice.numbers = false
            _ = try await tidy.run(choice, daemon: archive.daemon)
            #expect(try files(in: archive.folder) == ["Lake/a b.jpg", "Lake/c.jpg"])

            let rest = try await FolderTidy.find(
                [.trimSpaces, .numberExisting], in: place, folders: archive.daemon.folders
            )
            #expect(rest.spaces == nil)
            #expect(try await rest.run(rest.everything, daemon: archive.daemon) == 2)
            #expect(try files(in: archive.folder) == ["Lake/Lake-1.jpg", "Lake/Lake-2.jpg"])
            archive.controller.undo()
            try await until { (try? files(in: archive.folder)) == ["Lake/a b.jpg", "Lake/c.jpg"] }
        }
    }

    @Test("Makes one series of several")
    func combinesSeries() async throws {
        try await withArchive(["C/Lake-1.jpg", "C/Lake-2.jpg", "C/Lake-3.jpg", "C/Pond-1.jpg", "C/Pond-2.jpg"]) { archive in
            archive.controller.selectTab(.organize)
            let organize = archive.controller.organize
            try await until { organize.folder != nil }
            let subfolder = try #require(organize.all.first { $0.relativePath == "C" })
            #expect(subfolder.detectedSeries.map(\.maxNumber) == [3, 2])
            let series = SeriesModel(subfolder: subfolder, ruleID: archive.ruleID, daemon: archive.daemon)
            series.name = "Pond"
            #expect(!series.canRun, "There is no example yet")
            await series.look()
            #expect(series.canRun)
            #expect(await series.run() == 3)
            #expect(try files(in: archive.folder) == (1...5).map { "C/Pond-\($0).jpg" })
        }
    }

    @Test("Sends the files of the top of a folder to the subfolders that a person chooses")
    func sortsInbox() async throws {
        try await withArchive(["Lake/Lake-1.jpg", "Boat 7.jpg", "Pond 3.jpg", "Rome 1.jpg"]) { archive in
            let inbox = try #require(try await InboxModel.open(archive.ruleID, daemon: archive.daemon))
            let keys = Dictionary(uniqueKeysWithValues: inbox.contents.groups.map { ($0.displayKeyword.lowercased(), $0.id) })
            let (boat, pond, rome) = (try #require(keys["boat"]), try #require(keys["pond"]), try #require(keys["rome"]))
            inbox.choices[boat]?.target = .existing("Lake")
            inbox.choices[pond]?.newName = "Water"
            inbox.choices[rome]?.target = .stay
            #expect(inbox.movedCount == 2)
            #expect(await inbox.move() == 2)
            #expect(try files(in: archive.folder).contains("Rome 1.jpg"))
            #expect(try files(in: archive.folder).filter { $0.hasPrefix("Lake/") }.count == 2)
            #expect(try files(in: archive.folder).filter { $0.hasPrefix("Water/") }.count == 1)

            // Nothing asks about the photo that stays, but it can still go elsewhere.
            try await until { archive.browser.inboxCount == 0 && archive.browser.stayingCount == 1 }
            let later = try #require(try await InboxModel.open(archive.ruleID, daemon: archive.daemon))
            #expect(later.choices[rome]?.target == .stay && !later.canMove)
            later.choices[rome]?.isRemembered = false
            #expect(later.canMove && later.movedCount == 0)
            #expect(await later.move() == 0)
            try await until { archive.browser.inboxCount == 1 && archive.browser.stayingCount == 0 }
        }
    }

    @Test("A choice for new photos stays when a word is ignored, and a place that is always used can be forgotten")
    func keepsAndForgetsPlaces() async throws {
        try await withArchive(["Lake/Lake-1.jpg", "Rome.jpg", "scan_Paris.jpg"]) { archive in
            let inbox = try #require(try await InboxModel.open(archive.ruleID, daemon: archive.daemon))
            let rome = try #require(inbox.contents.groups.first { $0.displayKeyword == "Rome" }?.id)
            inbox.choices[rome]?.newName = "Italy"
            inbox.choices[rome]?.isRemembered = true
            await inbox.ignore("scan_")
            #expect(inbox.contents.groups.contains { $0.displayKeyword == "Paris" })
            #expect(inbox.choices[rome]?.newName == "Italy")
            #expect(await inbox.move() == 2)

            archive.controller.selectTab(.organize)
            let organize = archive.controller.organize
            try await until { organize.folder?.rememberedFolders.values.contains("Italy") == true }
            let word = try #require(organize.folder?.rememberedFolders.first { $0.value == "Italy" }?.key)
            organize.forgetFolder(of: word)
            try await until { organize.folder?.rememberedFolders[word] == nil }
        }
    }

    @Test("The frame of a crop follows the mouse, and the copy has its size")
    func crops() async throws {
        try await withArchive(["a.jpg"]) { archive in
            let a = archive.path("a.jpg")
            let photo = try #require(archive.browser.photo(a))
            let picture = try #require(NSImage(contentsOfFile: a)?.representations.first)
            let crop = CropModel(photo: photo, photos: archive.daemon.photos)
            crop.show(width: Double(picture.pixelsWide), height: Double(picture.pixelsHigh))
            crop.proportions = .square
            let side = min(picture.pixelsWide, picture.pixelsHigh)
            let path = try #require(await crop.save())
            #expect(path != a)
            let copy = try #require(NSImage(contentsOfFile: path)?.representations.first)
            #expect(abs(copy.pixelsWide - side) <= 1 && copy.pixelsWide == copy.pixelsHigh)
        }
    }

    @Test("A face is added, moved, resized and named, then written in the photo")
    func namesFaces() async throws {
        try await withArchive(["a.jpg"]) { archive in
            let a = archive.path("a.jpg")
            let photo = try #require(archive.browser.photo(a))
            let faces = FacesModel(photo: photo, faces: [], selection: nil, daemon: archive.daemon)
            await faces.look()
            #expect(faces.faces.isEmpty && !faces.hasChanges, "Nobody is in this picture")
            faces.show(width: 200, height: 100)
            faces.add(x: 0.5, y: 0.5)
            let id = try #require(faces.selection)
            #expect(faces.selected?.height == faces.selected.map { $0.width * 2 }, "Square on the photo")

            faces.move(id, x: 0.1, y: 0)
            faces.move(id, x: 2, y: 0.2)
            #expect(faces.selected?.x == 0.96 && abs((faces.selected?.y ?? 0) - 0.7) < 0.001, "From where the mouse started")
            #expect(faces.resting[id]?.x == 0.5, "The small picture waits for the end")
            faces.rest()
            #expect(faces.resting[id]?.x == 0.96)
            faces.resize(id, to: 0.9)
            #expect(faces.selected.map { $0.width <= 0.85 && $0.height <= 0.86 } == true)
            faces.resize(id, to: 0.2)
            faces.change(id) { $0.name = "Rose" }
            #expect(faces.selected?.name == "Rose" && faces.hasChanges)

            let saved = await archive.inspector.editor.save(MediaMetadataPatch(faceRegions: faces.faces), in: [a]) {
                $0.savedNotice($1)
            }
            #expect(saved.isComplete)
            try await until { archive.browser.photo(a)?.faceRegions.map(\.name) == ["Rose"] }
            faces.remove(id)
            #expect(faces.selection == nil)
        }
    }

    @Test("The answers of the family are read, corrected, then written in the photo")
    func savesAnswers() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let sent = archive.support.appendingPathComponent("Sent")
            try FileManager.default.createDirectory(at: sent, withIntermediateDirectories: true)
            let made = try await archive.daemon.exports.createQuestionnaire(.init(
                filePaths: [archive.path("a.jpg"), archive.path("b.jpg")], page: true, pdf: false, folder: sent.path
            ))
            #expect(made.photoCount == 2)
            let page = try #require(made.files.first).replacingOccurrences(of: ".html", with: "")
            let code = try #require(page.split(separator: " ").last)
            let answers = try #require(try await archive.daemon.exports.readQuestionnaire(
                AnswerSource(text: "Photo 1\nQuand : 1962\nHistoire : Au chalet\nCode : \(code)")
            ))
            let review = AnswersModel(answers: answers, daemon: archive.daemon)
            await confirmation("The button to save is told") { told in
                withObservationTracking { _ = review.edits } onChange: { told() }
                await review.review()
            }
            #expect(review.edits.count == 1 && !review.hasChanges)
            review.drafts[0].when = "1963"
            #expect(review.edits.isEmpty, "The core did not read the new date yet")
            await review.review()
            #expect(await review.save(with: archive.inspector.editor))
            try await until { archive.browser.photo(archive.path("a.jpg"))?.captureDateRaw?.hasPrefix("1963") == true }
            #expect(archive.browser.photo(archive.path("a.jpg"))?.caption == "Au chalet")
        }
    }

    @Test("Copies are made one by one, and the sizes are respected")
    func exports() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let out = archive.support.appendingPathComponent("Out")
            try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
            let paths = [archive.path("a.jpg"), archive.path("gone.jpg"), archive.path("b.jpg")]
            let made = await archive.daemon.exports.exportPhotos(paths, to: out, options: .init()) { _ in }
            #expect(made.exportedCount == 2 && made.failedCount == 1)
            #expect(made.firstFailure == .missing("gone.jpg"))

            let stopped = Task {
                await archive.daemon.exports.exportPhotos(paths, to: out, options: .init()) { _ in
                    withUnsafeCurrentTask { $0?.cancel() }
                }
            }
            let partial = await stopped.value
            #expect(partial.exportedCount == 1 && partial.failedCount == 0, "It stops after the first photo")
        }
    }

    @Test("Compares the version of GitHub with this one")
    func readsRelease() async throws {
        try await withArchive(["a.jpg"]) { archive in
            let check = UpdateCheck(folders: archive.daemon.folders)
            let file = "https://github.com/coredium98/Verso/releases/download/v1.50.0/Verso-macOS-arm64.dmg"
            let release = #"{ "tag_name": "v1.50.0", "assets": [{ "name": "Verso-macOS-arm64.dmg", "browser_download_url": "\#(file)" }] }"#
            let newer = try await check.read(release, current: "1.49.0")
            let same = try await check.read(release, current: "1.50.0")
            #expect(newer == .init(version: "1.50.0", url: try #require(URL(string: file))) && same == nil)
            let early = try await check.read(#"{ "tag_name": "v1.50.0", "assets": [] }"#, current: "1.49.0")
            #expect(early == nil, "Its files are not there yet")
        }
    }

    @Test("The dots show which spaces go away")
    func showsSpaces() {
        #expect(" a  b .jpg".showingStraySpaces == "·a ·b·.jpg")
    }
}
