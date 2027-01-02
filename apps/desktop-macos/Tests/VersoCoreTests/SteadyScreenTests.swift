import AppKit
import Foundation
import Observation
import Testing
@testable import VersoApp
@testable import VersoMetadata

/// What the person is doing stays in front of them while Verso saves, looks and answers.
@MainActor
@Suite("Steady screen", .serialized)
struct SteadyScreenTests {
    private func saveFaces(_ archive: Archive, _ names: [String], looksLike axis: Int, size: Double = 0.2) throws {
        var vector = [Float](repeating: 0.01, count: 512)
        vector[axis] = 0.9
        let face = DetectedFace(
            x: 0.5, y: 0.4, width: size, height: size, embedding: Data(vector: FaceEmbeddingEngine.l2Normalize(vector))
        )
        let scan = ScanIntelligenceEngine.scan(TestPicture.grid(cell: 16), faceRotationDeg: 0)
        let photos = names.compactMap { archive.browser.photo(archive.path($0)) }
        try SharedCore(directory: archive.support, language: "en").saveAnalyses(
            photos.map { PhotoAnalysis(photo: PhotoStamp($0), scan: scan, faces: [face]) }, model: PhotoIndexer.model
        )
    }

    private func save(_ archive: Archive, _ name: String, _ patch: MediaMetadataPatch) async {
        let saved = await archive.daemon.photos.apply(
            .init(filePaths: [archive.path(name)], patch: patch, undoGroupID: nil)
        )
        #expect(saved.updatedCount == 1)
    }

    @Test("A photo that gets its date stays in the photos without a date until another one is chosen")
    func keepsTheChosenPhoto() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg", "B/d.jpg"]) { archive in
            let browser = archive.browser
            archive.controller.selectTab(.overview)
            archive.controller.open(.gap(.missingDate))
            try await until { archive.names.count == 4 && !browser.isReadingDetails }
            let order = archive.names
            for name in ["b.jpg", "B/d.jpg"] {
                let path = archive.path(name)
                browser.select([path])
                await save(archive, name, MediaMetadataPatch(dateText: "1985"))
                try await until { browser.photo(path)?.hasDate == true }
                // Time for the core to give the new list.
                try await Task.sleep(for: .milliseconds(500))
                #expect(browser.selection == [path] && archive.inspector.paths == [path])
                #expect(archive.names == order.filter { $0 != "b.jpg" || name == "b.jpg" }, "Nothing moved")
            }
            browser.select([archive.path("a.jpg")])
            try await until { archive.names == ["a.jpg", "c.jpg"] }

            // A photo that is gone does not stay.
            try FileManager.default.removeItem(atPath: archive.path("a.jpg"))
            browser.reload()
            try await until { archive.names == ["c.jpg"] && browser.selection.isEmpty }
        }
    }

    @Test("The photos that are read serve the part of the folder that was opened meanwhile")
    func readsForTheOpenPart() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            await save(archive, "a.jpg", MediaMetadataPatch(dateText: "1985"))
            let added = archive.folder.appendingPathComponent("c.jpg")
            try TestPicture.write(TestPicture.grid(cell: 16), to: added)
            archive.controller.selectTab(.overview)
            archive.browser.reload()
            archive.controller.open(.gap(.missingDate))
            try await until { archive.names == ["b.jpg", "c.jpg"] }
        }
    }

    @Test("A name that was typed for a folder stays his when another one is open")
    func namesTheRightFolder() async throws {
        try await withArchive(["B/a.jpg"]) { archive in
            let other = archive.folder.deletingLastPathComponent().appendingPathComponent("Other/B", isDirectory: true)
            try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
            try TestPicture.write(TestPicture.grid(cell: 16), to: other.appendingPathComponent("z.jpg"))
            let id = try #require(await archive.daemon.folders.add([other.deletingLastPathComponent()]))
            archive.controller.selectTab(.organize)
            let organize = archive.controller.organize
            @MainActor func prefix(_ rule: String) -> String? {
                let folder = organize.contents?.rules.first { $0.id == rule }
                return folder?.discoveredSubfolders.first { $0.id == "B" }?.own.customPrefix
            }
            try await until { prefix(archive.ruleID) != nil && prefix(id) != nil }
            let before = try #require(organize.contents?.rules.first { $0.id == archive.ruleID })
            archive.controller.selectFolder(id)
            #expect(organize.folder?.id == id)
            organize.change("B", in: archive.ruleID) { $0.customPrefix = "Chalet" }
            organize.name(before, "Rome")
            try await until { organize.contents?.rules.first { $0.id == archive.ruleID }?.customPrefix == "Rome" }
            #expect(prefix(archive.ruleID) == "Chalet" && prefix(id) == "")
            #expect(organize.folder?.id == id && organize.folder?.customPrefix == "")
        }
    }

    @Test("A question stays open when the analysis finds another photo of its event")
    func keepsTheQuestion() throws {
        func key(_ paths: [String], missesDate: Bool = true) throws -> KeyPhoto {
            let event: [String: Any] = ["groupID": paths[0], "filePaths": paths, "clues": [String](), "isConfirmed": false]
            let json: [String: Any] = [
                "filePath": paths[0], "event": event, "missesDate": missesDate, "missesPlace": false,
            ]
            return try JSONDecoder().decode(KeyPhoto.self, from: JSONSerialization.data(withJSONObject: json))
        }
        let shown = try key(["b", "c"])
        let latest = try key(["a", "b", "c"])
        #expect(latest.id != shown.id && latest.asksTheSame(as: shown))
        #expect(latest.shown(as: shown).id == shown.id && latest.shown(as: shown).filePath == "a")
        #expect(try !key(["b", "c"], missesDate: false).asksTheSame(as: shown), "It has its date now")
        #expect(try !key(["d"]).asksTheSame(as: shown))
    }

    @Test("The faces of a folder do not wait for the ones of the folder before")
    func forgetsTheFolderBefore() async throws {
        try await withArchive(["a.jpg", "b.jpg", "B/c.jpg", "B/d.jpg"]) { archive in
            let faces = archive.inspector.faces
            try saveFaces(archive, ["B/c.jpg", "B/d.jpg"], looksLike: 0)
            faces.choose(archive.ruleID, subfolder: nil)
            faces.read(looksFirst: true)
            #expect(faces.isAnalyzing)
            faces.choose(archive.ruleID, subfolder: "B")
            #expect(!faces.isAnalyzing)
            try await until { faces.groups.count == 1 }
        }
    }

    @Test("Another group that was opened stays open when the one before is saved")
    func keepsTheOtherGroup() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg", "d.jpg"]) { archive in
            let faces = archive.inspector.faces
            try saveFaces(archive, ["a.jpg", "b.jpg"], looksLike: 0)
            try saveFaces(archive, ["c.jpg", "d.jpg"], looksLike: 9)
            faces.choose(archive.ruleID, subfolder: nil)
            faces.read()
            try await until { faces.groups.count == 2 }
            let (first, second) = (faces.groups[0], faces.groups[1])
            faces.toggle(first)
            faces.name = "Rose"
            let saving = Task { await faces.confirm() }
            try await until { archive.inspector.editor.isBusy }
            faces.toggle(second)
            faces.name = "Pau"
            await saving.value
            #expect(faces.openID == second.id && faces.name == "Pau")
            try await until { faces.groups.count == 1 }
            #expect(faces.openID == second.id && faces.name == "Pau")
        }
    }

    @Test("A name being typed stays when Verso recognizes the person meanwhile")
    func keepsTheTypedName() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg"]) { archive in
            let (browser, faces) = (archive.browser, archive.inspector.faces)
            try saveFaces(archive, ["a.jpg", "b.jpg", "c.jpg"], looksLike: 0)
            faces.choose(archive.ruleID, subfolder: nil)
            faces.read()
            try await until { faces.groups.count == 1 }
            faces.toggle(faces.groups[0])
            faces.name = "Ros"
            // The same person gets a name in the panel of one photo.
            let face = try #require(faces.groups[0].faces.first { $0.filename == "a.jpg" })
            var region = face.faceRegion
            region.name = "Rose"
            let named = await archive.inspector.editor.approve([.init(filePath: face.filePath, faceRegion: region)]) { _, _ in "" }
            #expect(named.updatedCount == 1)
            try await until { browser.photo(face.filePath)?.faceRegions.map(\.name) == ["Rose"] }
            faces.read()
            try await until { faces.groups.first?.faces.count == 2 }
            #expect(faces.open != nil && faces.name == "Ros" && faces.open?.personName == nil)
        }
    }

    @Test("A story goes to the photo that it is about, even when another one is chosen")
    func tellsTheRightPhoto() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let (browser, panel) = (archive.browser, archive.inspector)
            let (a, b) = (archive.path("a.jpg"), archive.path("b.jpg"))
            browser.select([b])
            panel.recorder.onStory("July 1978 in Montréal with Paul", a, false)
            try await until { browser.photo(a)?.people == ["Paul"] }
            await archive.daemon.finishChanges()
            #expect(browser.photo(b)?.caption == nil && browser.photo(b)?.people == [])
            #expect(panel.paths == [b] && panel.typedCaption.isEmpty)
        }
    }

    @Test("The button of a message goes away with what it takes back")
    func observesTheButton() {
        let model = WindowModel()
        model.noticeAction = NoticeAction(title: "Undo", isUndo: true) {}
        final class Seen: @unchecked Sendable { var changed = false }
        let seen = Seen()
        withObservationTracking { _ = model.noticeAction } onChange: { seen.changed = true }
        model.noticeAction = nil
        #expect(seen.changed)
    }

    @Test("Photos that look the same keep the date they have, and are not offered after an undo")
    func fillsOnlyWhatIsMissing() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg", "B/d.jpg"]) { archive in
            let (browser, panel) = (archive.browser, archive.inspector)
            await save(archive, "b.jpg", MediaMetadataPatch(dateText: "1970-05-04"))
            try await until { browser.photo(archive.path("b.jpg"))?.hasDate == true }
            let photos = ["a.jpg", "b.jpg", "c.jpg"].compactMap { browser.photo(archive.path($0)) }
            let scan = ScanIntelligenceEngine.scan(TestPicture.grid(cell: 16), faceRotationDeg: 0)
            let core = SharedCore(directory: archive.support, language: "en")
            @MainActor func look() throws {
                let latest = photos.compactMap { browser.photo($0.filePath) }
                try core.saveAnalyses(
                    latest.map { PhotoAnalysis(photo: PhotoStamp($0), scan: scan, faces: []) }, model: PhotoIndexer.model
                )
            }
            try look()
            browser.select([archive.path("a.jpg")])
            panel.typedDate = "1985-07-14"
            panel.typedPlace = "Québec"
            try await until { panel.canApply }
            await panel.apply()
            try look()
            try await until { panel.similar != nil }
            let offer = try #require(panel.similar)
            let dated = offer.edits.filter { $0.patch.dateText != nil }
            #expect(dated.flatMap(\.paths).allSatisfy { $0.hasSuffix("/c.jpg") }, "The other one has its date")
            #expect(dated.allSatisfy { $0.patch.placeText == nil && $0.patch.city == nil })

            archive.controller.undo()
            try await until { panel.similar == nil }
        }
    }

    @Test("A merge or a renaming that fails says so, and its window stays")
    func tellsAFailure() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let (a, b) = (archive.path("a.jpg"), archive.path("b.jpg"))
            try FileManager.default.removeItem(atPath: b)
            let worked = await archive.controller.merge([CopiesToMerge(keep: [b], leave: [a], answers: [])])
            #expect(!worked && FileManager.default.fileExists(atPath: a))
        }
    }

    @Test("The button of a folder follows what is chosen")
    func namesTheHeaderButton() async throws {
        try await withArchive(["a.jpg", "b.jpg", "B/c.jpg"]) { archive in
            let (browser, text) = (archive.browser, archive.controller.model.text)
            let window = archive.controller.window
            @MainActor func title() -> String? {
                find(NSButton.self, in: find(PhotoFolderHeader.self, in: window?.contentView))?.title
            }
            try await until { title() == text.selectSection }
            browser.selectAll()
            try await until { title() == text.deselect }
            browser.select([archive.path("a.jpg")])
            try await until { title() == text.selectSection }
        }
    }

    @Test("A refused suggestion comes back with an undo")
    func takesARefusalBack() async throws {
        try await withArchive(["a.jpg"]) { archive in
            await save(archive, "a.jpg", MediaMetadataPatch(dateText: "1970-07-12", people: ["Rose"]))
            struct Birth: Encodable { let name: String, year: Int }
            _ = try await archive.daemon.change("setBirthYear", Birth(name: "Rose", year: 1983))
            let panel = archive.inspector
            archive.browser.select([archive.path("a.jpg")])
            try await until { panel.suggestions.dateProblemKey != nil }
            let key = try #require(panel.suggestions.dateProblemKey)
            panel.refuse(key)
            // Something else changes while the answer is saved.
            archive.daemon.folders.pushSnapshot()
            #expect(panel.refused.contains(key))
            try await until { panel.suggestions.dateProblem == nil }
            archive.controller.undo()
            try await until { panel.suggestions.dateProblemKey == key && !panel.refused.contains(key) }
        }
    }

    @Test("The event of a folder does not open over another folder")
    func opensNoOldEvent() async throws {
        try await withArchive(["a.jpg", "B/b.jpg"]) { archive in
            archive.controller.selectTab(.overview)
            let overview = archive.controller.overview
            try await until { overview.todo != nil }
            let path = archive.path("a.jpg")
            let json = """
            { "filePath": "\(path)", "missesDate": true, "missesPlace": true,
              "event": { "groupID": "g", "filePaths": ["\(path)"], "clues": [], "isConfirmed": false } }
            """
            let key = try JSONDecoder().decode(KeyPhoto.self, from: Data(json.utf8))
            overview.answer(key, for: path, with: DraftFields(date: "1985-07-14"))
            archive.controller.selectFolder("\(archive.ruleID)/B")
            try await until { !overview.isBusy }
            #expect(overview.sheet == nil)
        }
    }
}
