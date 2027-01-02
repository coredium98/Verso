import AppKit
import Foundation
import MapKit
import Testing
@testable import VersoMetadata
@testable import VersoApp

/// The native overview of a real folder. The shared core counts, finds and writes.
@Suite("Overview of a folder", .serialized)
@MainActor
struct OverviewTests {
    private func showOverview(of archive: Archive) throws -> FolderOverviewModel {
        archive.controller.selectTab(.overview)
        return archive.controller.overview
    }

    private func describe(
        _ archive: Archive, _ name: String, date: String? = nil, people: [String]? = nil, place: String? = nil
    ) async throws {
        let saved = await archive.daemon.photos.apply(.init(
            filePaths: [archive.path(name)],
            patch: MediaMetadataPatch(dateText: date, city: place, people: people), undoGroupID: nil
        ))
        let written = try #require(saved.updatedItems.first)
        // An analysis belongs to one version of the file.
        try await until { archive.browser.photo(written.filePath)?.modifiedAtUnixMs == written.modifiedAtUnixMs }
    }

    /// What the analysis of the Mac would have seen in this photo.
    private func saveScan(
        _ archive: Archive, _ name: String, printed: String? = nil, rotation: Int = 0, cast: String = "neutral",
        hash: UInt64? = nil, print: [Float] = []
    ) throws {
        let photo = try #require(archive.browser.photo(archive.path(name)))
        let scan = PhotoScan(
            dhash: hash, rotationDeg: rotation, ocrDateIso: nil, ocrDateRaw: printed, ocrText: nil, sceneTags: [],
            sharpness: 50, colorCast: cast, featurePrint: Data(vector: print)
        )
        try SharedCore(directory: archive.support, language: "en").saveAnalyses(
            [PhotoAnalysis(photo: PhotoStamp(photo), scan: scan, faces: [])], model: PhotoIndexer.model
        )
    }

    private func date(_ archive: Archive, _ path: String) -> String? {
        archive.browser.photo(path)?.captureDateRaw.map { String($0.prefix(10)) }
    }

    @Test("Opens a part of the folder in its place, and comes back")
    func opensParts() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg"]) { archive in
            try await describe(archive, "a.jpg", date: "1974-07-01", people: ["Rose"], place: "Québec")
            try await describe(archive, "b.jpg", date: "1985-07-01", people: ["Rose", "Paul"])
            let controller = archive.controller, browser = archive.browser
            let window = try #require(controller.window)
            let split = try #require(window.contentViewController as? NSSplitViewController)
            let grid = try #require(find(PhotoCollectionView.self, in: window.contentView))
            browser.select([archive.path("a.jpg")])

            let overview = try showOverview(of: archive)
            #expect(controller.model.screen == .overview)
            #expect(grid.isHiddenOrHasHiddenAncestor)
            #expect(split.splitViewItems.last?.isCollapsed == true)
            #expect(browser.selection.isEmpty && !controller.canRun(.trash), "Nothing hidden can be changed")
            #expect(!controller.canGoBack)
            try await until { overview.summary?.withDate == 2 }
            let summary = try #require(overview.summary)
            #expect(summary.photoCount == 3)
            #expect(summary.withPeople == 2)
            #expect(summary.withPlace == 1)
            #expect(summary.decades.map(\.year).sorted() == [1970, 1980])
            #expect(summary.people.first { $0.name == "Rose" }?.photoCount == 2)

            let parts: [(FolderPart, [String])] = [
                (.gap(.missingDate), ["c.jpg"]), (.person("Rose"), ["a.jpg", "b.jpg"]), (.decade(1980), ["b.jpg"]),
                (.year(1974), ["a.jpg"]), (.place("Québec"), ["a.jpg"]),
                (.spot(name: "Lake", paths: [archive.folder.path + "/c.jpg"]), ["c.jpg"]),
            ]
            for (part, names) in parts {
                controller.open(part)
                #expect(controller.model.screen == .photos && controller.canGoBack)
                try await until { archive.names == names }
                #expect(window.title == part.title(controller.model.text))
            }
            browser.select([archive.path("c.jpg")])
            #expect(controller.canRun(.rename))
            controller.goBack()
            #expect(controller.model.screen == .overview && window.title != "Lake")

            controller.open(.person("Paul"))
            controller.selectTab(.overview)
            #expect(controller.model.openPart == nil)
            controller.selectTab(.studio)
            try await until { archive.names.count == 3 }
        }
    }

    @Test("One answer serves the printed dates of a folder, and one undo takes them all back")
    func trustsPrintedDates() async throws {
        try await withArchive(["B/1.jpg", "B/2.jpg", "B/3.jpg"]) { archive in
            for (name, printed) in [("1", "25 7 '94"), ("2", "25 7 '94"), ("3", "26 7 '94")] {
                try saveScan(archive, "B/\(name).jpg", printed: printed)
            }
            let overview = try showOverview(of: archive)
            try await until { overview.todo?.printedDates.count == 1 }
            #expect(overview.rows.contains { $0.kind == .printedDates })
            let folder = try #require(overview.todo?.printedDates.first)
            overview.trust(folder, .no)
            try await until { overview.todo?.answeredPrintedDates.count == 1 && !overview.isBusy }
            #expect(!overview.rows.contains { $0.kind == .printedDates })
            overview.trust(folder, nil)
            try await until { overview.todo?.printedDates.count == 1 && !overview.isBusy }

            let days = folder.days.map { (date: $0.datesISO[0], paths: $0.filePaths) }
            let paths = days.flatMap(\.paths)
            #expect(paths.count == 3)
            overview.date(folder, days)
            try await until { overview.todo?.printedDates.isEmpty == true && !overview.isBusy }
            #expect(Set(paths.map { date(archive, $0) }) == ["1994:07:25", "1994:07:26"])
            guard case let .photos(undone) = try await archive.daemon.undoLatestAction() else {
                Issue.record("The photos did not change")
                return
            }
            #expect(undone.updatedCount == 3)
            try await until { paths.allSatisfy { date(archive, $0) == nil } }
        }
    }

    @Test("A photo that receives a date gives it to its event, which becomes an album")
    func groupsEvent() async throws {
        try await withArchive((1...9).map { "B/\($0).jpg" }) { archive in
            // Four photos at the lake, then five in a church. Most have a date: the core then compares
            // what they show. The hashes are far from each other: these are different pictures, not copies.
            for number in 1...9 {
                let name = "B/\(number).jpg"
                if number > 4 { try await describe(archive, name, date: "1991-05-04") }
                let place: [Float] = number > 4 ? [0, 1, 0.1] : [1, 0.1, 0]
                try saveScan(archive, name, hash: 63 << UInt64((number - 1) * 6), print: place)
            }
            // The core reads the paper and the clothes in the pictures.
            _ = try await archive.daemon.photoIndex.analyzePeople(
                ruleID: archive.ruleID, subfolder: nil, analyzeFirst: true
            )
            let overview = try showOverview(of: archive)
            try await until { !overview.keyPhotos.isEmpty }
            let key = try #require(overview.keyPhotos.first { $0.missesDate })
            #expect(key.missesPlace)
            #expect(key.event.filePaths.count == 4)

            overview.answer(key, for: key.filePath, with: DraftFields(date: "1985-07-14"))
            try await until { overview.sheet != nil }
            guard case let .event(event) = overview.sheet else {
                Issue.record("The event must open")
                return
            }
            #expect(date(archive, key.filePath) == "1985:07:14")
            let found = try #require(await overview.sharedDetails(of: event.filePaths)?.date)
            #expect(found.missing.count == 3)
            overview.confirm(event, .init(
                paths: event.filePaths, album: "Lake",
                edits: [PhotoEdit(patch: .init(exifDateString: found.exifDateString), paths: found.missing)],
                withoutPlace: []
            ))
            try await until { overview.sheet == nil && !overview.isBusy }
            overview.sheetClosed()
            #expect(event.filePaths.allSatisfy { date(archive, $0) == "1985:07:14" })
            struct Snapshot: Decodable { let albums: [Album] }
            struct Album: Decodable { let name: String }
            let state = try JSONDecoder().decode(
                Snapshot.self, from: Data(try await archive.daemon.folders.snapshot().text.utf8)
            )
            #expect(state.albums.map(\.name) == ["Lake"])
            #expect(overview.keyPhotos.count == 1, "Only the church is left: the lake was already seen")

            // One undo takes back all that the window of the event did.
            archive.controller.undo()
            let others = event.filePaths.filter { $0 != key.filePath }
            try await until { others.allSatisfy { date(archive, $0) == nil } }
            #expect(date(archive, key.filePath) == "1985:07:14", "It was saved before the window opened")
            try await until { overview.keyPhotos.count == 2 || overview.todo?.events.isEmpty == false }
        }
    }

    @Test("A birth year is asked once for each person")
    func asksBirthYears() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            try await describe(archive, "a.jpg", people: ["Rose"])
            try await describe(archive, "b.jpg", people: ["Paul"])
            let overview = try showOverview(of: archive)
            try await until { overview.todo?.births.unknown.sorted() == ["Paul", "Rose"] }
            overview.saveYear("setBirthYear", of: "Rose", 1950)
            try await until { overview.todo?.births.unknown == ["Paul"] && !overview.isBusy }
            overview.forgetBirth(of: "Paul")
            try await until { overview.todo?.births.unknown.isEmpty == true }
        }
    }

    @Test("The contacts answer as soon as Verso can read them")
    func takesBirthYearsOfContacts() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            try await describe(archive, "a.jpg", people: ["Louise Tremblay", "Maman"])
            try await describe(archive, "b.jpg", people: ["Zoé Roy"])
            let overview = try showOverview(of: archive)
            try await until { overview.todo?.births.unknown.count == 3 }
            var news: [Int] = []
            archive.daemon.contactYears.news.add { news.append($0) }
            try await archive.daemon.contactYears.use(
                [
                    .init(name: "Louise Tremblay", nickname: "", birthYear: 1952),
                    .init(name: "Zoé Roy", nickname: "", birthYear: nil),
                ],
                [.init(words: ["Mother", "mère"], name: "Louise Tremblay")]
            )
            // The open folder follows by itself: nothing is confirmed, and only the unknown year is asked.
            try await until { overview.todo?.births.unknown == ["Zoé Roy"] && overview.todo?.births.people.isEmpty == true }
            #expect(news == [2])

            let settings = SettingsModel(daemon: archive.daemon)
            await settings.readContacts()
            #expect(settings.contacts?.years.map(\.name) == ["Louise Tremblay", "Maman"])
            #expect(settings.contacts?.years.allSatisfy { $0.year == 1952 && $0.contact == "Louise Tremblay" } == true)
        }
    }

    /// The contacts come from a file of the test. Those of the Mac are never read.
    @Test(
        "A wrong contact is replaced from the page of the person, with its year",
        .enabled(if: PrivacyAccess.contacts.status != .allowed)
    )
    func correctsContact() async throws {
        try await withArchive(["a.jpg"]) { archive in
            try await describe(archive, "a.jpg", people: ["Maman"])
            let cards = [("Louise Roy", "1932-08-09"), ("Louise Tremblay", "1941-01-02")]
                .map { "BEGIN:VCARD\nVERSION:3.0\nFN:\($0)\nBDAY:\($1)\nEND:VCARD\n" }.joined()
            let file = archive.support.appendingPathComponent("contacts.vcf")
            try cards.write(to: file, atomically: true, encoding: .utf8)
            _ = try await archive.daemon.exports.importContacts(file.path)

            let years = archive.controller.makePersonYears("Maman")
            await years.link(to: "Louise Roy")
            #expect(years.contact == "Louise Roy" && years.life?.birthYear == 1932)
            await years.link(to: "Louise Tremblay")
            #expect(years.contact == "Louise Tremblay" && years.life?.birthYear == 1941)
            await years.save("setDeathYear", 1999)
            #expect(years.life?.deathYear == 1999)
            await years.save("setDeathYear", nil)
            #expect(years.life?.deathYear == nil)
        }
    }

    @Test("What the person answered once is not asked again")
    func remembersAnswers() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            try await describe(archive, "a.jpg", date: "1970-07-12", people: ["Rose"])
            struct Birth: Encodable { let name: String, year: Int }
            _ = try await archive.daemon.change("setBirthYear", Birth(name: "Rose", year: 1983))
            let overview = try showOverview(of: archive)
            try await until { overview.needsBackup && overview.todo?.rows.contains { $0.kind == .impossibleDate } == true }
            overview.hasOtherCopy()

            archive.controller.selectTab(.studio)
            archive.browser.select([archive.path("a.jpg")])
            try await until { archive.inspector.suggestions.dateProblemKey != nil }
            archive.inspector.refuse(try #require(archive.inspector.suggestions.dateProblemKey))
            try await until { archive.inspector.suggestions.dateProblem == nil }

            archive.controller.selectTab(.overview)
            try await until { overview.todo?.rows.contains { $0.kind == .impossibleDate } == false }
            // Another window, or the next time that the app opens.
            archive.daemon.folders.pushSnapshot()
            try await Task.sleep(for: .milliseconds(600))
            #expect(!overview.needsBackup)
        }
    }

    @Test("A backup that was just chosen takes the warning away")
    func followsBackup() async throws {
        try await withArchive(["a.jpg"]) { archive in
            let overview = try showOverview(of: archive)
            try await until { overview.needsBackup }
            let disk = archive.support.deletingLastPathComponent().appendingPathComponent("Disk")
            try FileManager.default.createDirectory(at: disk, withIntermediateDirectories: true)
            _ = try await archive.daemon.exports.chooseBackupFolder(disk.path)
            try await until { !overview.needsBackup }
        }
    }

    @Test("Someone named in another folder keeps the same name here")
    func proposesNamesOfEveryFolder() async throws {
        try await withArchive(["a.jpg"]) { archive in
            try await describe(archive, "a.jpg", people: ["Zoé Roy"])
            let other = archive.folder.deletingLastPathComponent().appendingPathComponent("Other")
            try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
            try TestPicture.write(TestPicture.grid(cell: 16), to: other.appendingPathComponent("b.jpg"))
            let id = try #require(await archive.daemon.folders.add([other]))
            archive.daemon.folders.pushSnapshot()
            try await until { archive.controller.model.has(id) }
            archive.controller.selectFolder(id)
            try await until { archive.names == ["b.jpg"] }
            try await until { archive.browser.people == ["Zoé Roy"] }
        }
    }

    @Test("Turns photos, and makes restored copies beside the originals")
    func correctsPictures() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg"]) { archive in
            try saveScan(archive, "a.jpg", rotation: 90)
            try saveScan(archive, "b.jpg", cast: "magenta")
            try saveScan(archive, "c.jpg", cast: "faded")
            let original = try Data(contentsOf: URL(fileURLWithPath: archive.path("b.jpg")))
            let overview = try showOverview(of: archive)
            try await until { overview.todo?.faded.count == 2 && overview.todo?.rotations.count == 1 }
            overview.toggle(.retouches)
            #expect(overview.openID == .retouches)

            overview.rotate(try #require(overview.todo?.rotations.first))
            try await until { overview.todo?.rotations.isEmpty == true && !overview.isBusy }
            // A copy made from the photo itself counts too.
            _ = try await archive.daemon.photos.saveRestoredCopy(of: archive.path("c.jpg"), strength: 0.5)
            try await until { overview.todo?.faded.map(\.filePath) == [archive.path("b.jpg")] }
            let faded = try #require(overview.todo?.faded)
            overview.restore(faded)
            try await until { overview.todo?.faded.isEmpty == true && !overview.isBusy }
            #expect(overview.restored == nil)
            try await until { archive.browser.allPaths.count == 5 }
            #expect(try Data(contentsOf: URL(fileURLWithPath: archive.path("b.jpg"))) == original)
        }
    }

    @Test("The large map stays open while the folder changes under it")
    func keepsLargeMap() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            func locate(_ name: String, _ latitude: Double) async {
                _ = await archive.daemon.photos.apply(.init(
                    filePaths: [archive.path(name)],
                    patch: MediaMetadataPatch(gps: .init(latitude: latitude, longitude: -71.2)), undoGroupID: nil
                ))
            }
            let overview = try showOverview(of: archive)
            await locate("a.jpg", 46.8)
            try await until { overview.summary?.map.count == 1 }
            overview.sheet = .map
            let window = try #require(archive.controller.window)
            try await until { window.attachedSheet != nil }
            let map = window.attachedSheet

            await locate("b.jpg", 48.1)
            try await until { overview.summary?.map.count == 2 }
            #expect(window.attachedSheet === map)

            for name in ["a.jpg", "b.jpg"] { try FileManager.default.removeItem(atPath: archive.path(name)) }
            archive.browser.reload()
            try await until { overview.summary?.photoCount == 0 && !archive.browser.isLoading }
            try await Task.sleep(for: .milliseconds(500))
            #expect(window.attachedSheet === map && overview.sheet != nil)

            overview.sheet = nil
            try await until { window.attachedSheet == nil }
        }
    }

    @Test("The map holds all the places, near the poles and far from each other too")
    func framesPlaces() throws {
        func spots(_ places: [(Double, Double)]) throws -> [FolderSummary.Spot] {
            let list = places.map { ["label": "", "latitude": $0.0, "longitude": $0.1, "filePaths": ["a.jpg"]] as [String: Any] }
            return try JSONDecoder().decode([FolderSummary.Spot].self, from: JSONSerialization.data(withJSONObject: list))
        }
        for places in [[(46.8, -71.2)], [(46.8, -71.2), (48.9, 2.35)], [(90, 0), (-90, 180), (0, -180)], [(85, 179)]] {
            let spots = try spots(places)
            let map = MKMapRect.around(spots)
            #expect(MKMapRect.world.contains(map) && map.width > 0 && map.height > 0)
            for spot in spots {
                let point = MKMapPoint(spot.coordinate)
                #expect(point.x >= map.minX && point.x <= map.maxX && point.y >= map.minY && point.y <= map.maxY)
            }
        }
        // One place shows its surroundings, not the whole world.
        #expect(MKMapRect.around(try spots([(46.8, -71.2)])).width < MKMapRect.world.width / 300)
    }

    @Test("Photos that may be different only leave when the person says so")
    func keepsDifferentPhotos() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg", "d.jpg"]) { archive in
            try TestPicture.write(TestPicture.stripes(width: 256), to: URL(fileURLWithPath: archive.path("d.jpg")))
            for (name, hash) in [("a.jpg", 0xF0F0), ("b.jpg", 0xF0F1), ("c.jpg", 0xFF00_FF00), ("d.jpg", 0xFF00_FF01)] {
                try saveScan(archive, name, hash: UInt64(hash))
            }
            let overview = try showOverview(of: archive)
            try await until { overview.todo?.duplicateGroups.count == 2 }
            let groups = try #require(overview.todo?.duplicateGroups)
            let review = MergeReview(groups: groups, plan: overview.planMerges)
            await review.read()
            let different = try #require(groups.first { $0.members.contains { $0.filename == "d.jpg" } })
            #expect(groups.map(review.isIncluded) == groups.map { $0.id != different.id })
            #expect(review.ready.count == 1)
            #expect(groups.map { review.plan(of: $0)?.isExact } == groups.map { $0.id != different.id })
            review.include(different, true)
            #expect(review.ready.count == 2)
        }
    }

    @Test("A copy leaves once the photo that stays says all that it says, and one undo brings both back")
    func mergesCopies() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg"]) { archive in
            try await describe(archive, "a.jpg", people: ["Rose"])
            try await describe(archive, "b.jpg", date: "1985-07-14", people: ["Rose", "Paul"])
            try saveScan(archive, "a.jpg", hash: 0xF0F0)
            try saveScan(archive, "b.jpg", hash: 0xF0F1)
            try saveScan(archive, "c.jpg", hash: 0xFFFF_FFFF_0000_0000)
            let overview = try showOverview(of: archive)
            try await until { overview.todo?.duplicateGroups.count == 1 }
            let group = try #require(overview.todo?.duplicateGroups.first)
            #expect(group.members.map(\.filename).sorted() == ["a.jpg", "b.jpg"])
            let a = archive.path("a.jpg"), b = archive.path("b.jpg")
            let review = MergeReview(groups: [group], plan: overview.planMerges)
            for path in [a, b] { review.keep(path, path == a) }
            #expect(review.ready.isEmpty, "Nothing is known yet")
            await review.read()
            let plan = try #require(review.plan(of: group))
            #expect(plan.added == [.init(kind: .date, text: "1985-07-14"), .init(kind: .person, text: "Paul")])
            review.keep(b, true)
            await review.read()
            #expect(review.ready.isEmpty, "A merge needs a photo that leaves")
            review.keep(b, false)

            overview.sheet = .duplicates([group])
            try await until { archive.controller.window?.attachedSheet != nil }
            overview.sheet = nil
            try await until { archive.controller.window?.attachedSheet == nil }

            await archive.controller.merge(review.ready)
            #expect(FileManager.default.fileExists(atPath: a) && !FileManager.default.fileExists(atPath: b))
            try await until { archive.browser.photo(a)?.people == ["Rose", "Paul"] }
            #expect(date(archive, a) == "1985:07:14")
            try await until { overview.todo?.duplicateGroups.isEmpty == true }
            archive.controller.undo()
            try await until { FileManager.default.fileExists(atPath: b) }
            try await until { archive.browser.photo(a)?.people == ["Rose"] }
            try await until { overview.todo?.duplicateGroups.count == 1 }
        }
    }

    @Test("Merges several groups at once, and asks which date is right")
    func mergesSeveralGroups() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg", "d.jpg"]) { archive in
            try await describe(archive, "a.jpg", date: "1987-12-25")
            try await describe(archive, "b.jpg", date: "1985-12-25")
            for (name, hash) in [("a.jpg", 0xF0F0), ("b.jpg", 0xF0F1), ("c.jpg", 0xFF00_FF00), ("d.jpg", 0xFF00_FF01)] {
                try saveScan(archive, name, hash: UInt64(hash))
            }
            let overview = try showOverview(of: archive)
            try await until { overview.todo?.duplicateGroups.count == 2 }
            let groups = try #require(overview.todo?.duplicateGroups)
            let review = MergeReview(groups: groups, plan: overview.planMerges)
            await review.read()
            #expect(review.ready.count == 1, "The other group waits for an answer")
            let dated = try #require(groups.first { review.plan(of: $0)?.questions.isEmpty == false })
            let question = try #require(review.plan(of: dated)?.questions.first)
            #expect(question.map(\.text).sorted() == ["1985-12-25", "1987-12-25"])
            review.answer(question, with: .init(kind: .date, text: "1987-12-25"), in: dated)
            review.answer(question, with: .init(kind: .date, text: "1985-12-25"), in: dated)
            #expect(review.plan(of: dated)?.questions.first == question, "The questions stay on screen")
            #expect(review.ready.count == 1, "Not merged before the answer is worked out")
            await review.read()
            #expect(review.ready.count == 2)
            review.include(dated, false)
            #expect(review.ready.count == 1)
            review.include(dated, true)

            let leaving = review.ready.flatMap(\.leave), stays = review.copies(of: dated).keep[0]
            await archive.controller.merge(review.ready)
            #expect(leaving.count == 2 && !leaving.contains { FileManager.default.fileExists(atPath: $0) })
            try await until { date(archive, stays) == "1985:12:25" }
            archive.controller.undo()
            try await until { leaving.allSatisfy { FileManager.default.fileExists(atPath: $0) } }
            try await until { overview.todo?.duplicateGroups.count == 2 }
        }
    }

    @Test("Photos that the person keeps are not offered again, until a new one looks the same")
    func keepsLookAlikes() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg", "d.jpg", "e.jpg"]) { archive in
            for (name, hash) in [("a.jpg", 0xF0F0), ("b.jpg", 0xF0F0), ("c.jpg", 0xFF00_FF00), ("d.jpg", 0xFF00_FF00), ("e.jpg", 0xFF00_FF00)] {
                try saveScan(archive, name, hash: UInt64(hash))
            }
            let overview = try showOverview(of: archive)
            try await until { overview.todo?.duplicateGroups.count == 2 }
            let pair = try #require(overview.todo?.duplicateGroups.first { $0.members.count == 2 })
            overview.keepAll(pair)
            try await until { overview.todo?.duplicateGroups.count == 1 }

            // Two of three stay after a merge: the person chose both.
            let three = try #require(overview.todo?.duplicateGroups.first).members.map(\.filePath)
            await archive.controller.merge([.init(keep: Array(three.prefix(2)), leave: [three[2]], answers: [])])
            #expect(!FileManager.default.fileExists(atPath: three[2]))
            try await until { overview.todo?.duplicateGroups.isEmpty == true }
            archive.controller.undo()
            try await until { overview.todo?.duplicateGroups.first?.members.count == 3 }
        }
    }
}
