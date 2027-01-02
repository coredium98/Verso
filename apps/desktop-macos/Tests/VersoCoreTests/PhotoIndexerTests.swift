import CoreGraphics
import Foundation
import os
import Testing
@testable import VersoMetadata

@Suite("Photo index of the Mac app")
struct PhotoIndexerTests {
    private struct Scans: Decodable {
        struct Insight: Decodable {
            let suggestedRotationDeg: Int
            let sharpnessScore: Double?
            let detectedColorCast: String?
        }
        struct Group: Decodable {
            struct Member: Decodable { let filename: String }
            let members: [Member]
        }
        let insights: [String: Insight]
        let duplicateGroups: [Group]
    }

    private struct Similar: Decodable {
        struct Match: Decodable { let filename: String }
        let matches: [Match]
    }

    private struct People: Decodable {
        struct Face: Decodable { let dismissKey: String }
        struct Group: Decodable {
            let personName: String?
            let photoCount: Int
            let tiles: [[Face]]
        }
        let indexedPhotoCount: Int
        let groups: [Group]
        var known: [Group] { groups.filter { $0.personName != nil } }
    }

    private struct Stats: Decodable {
        let indexedPhotoCount: Int
        let indexedFaceCount: Int
        let dismissedSuggestionCount: Int
    }

    private func decode<Value: Decodable>(_ json: CoreJSON) throws -> Value {
        try JSONDecoder().decode(Value.self, from: Data(json.text.utf8))
    }

    private func withFolder(_ body: (URL) async throws -> Void) async throws {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoPhotoIndex-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        try await body(folder)
    }

    private func summary(_ file: URL) throws -> MediaMetadataSummary {
        try #require(MediaMetadataInspector.fastSummary(fileURL: file, relativeFolder: ""))
    }

    @Test("Analyzes each photo once, and again only when it changes")
    func analyzesChanges() async throws {
        try await withFolder { folder in
            let core = makeSharedCore(in: folder)
            let files = ["original.jpg", "copy.jpg", "other.jpg"].map(folder.appendingPathComponent)
            try TestPicture.write(TestPicture.stripes(width: 400), to: files[0])
            try TestPicture.write(TestPicture.stripes(width: 200), to: files[1])
            try TestPicture.write(TestPicture.stripes(width: 400, reversed: true), to: files[2])
            let unreadable = folder.appendingPathComponent("broken.jpg")
            try Data("not a picture".utf8).write(to: unreadable)

            let photos = try (files + [unreadable]).map(summary)
            let indexer = PhotoIndexer(core: core)
            try await indexer.run(photos)
            let stamps = photos.map(PhotoStamp.init)
            #expect(
                try core.outdatedPhotos(stamps, model: PhotoIndexer.model) == [photos[3].filePath]
            )

            let scans: Scans = try decode(core.callJSON("analyzeScans", photos))
            #expect(scans.insights.count == 3)
            #expect(scans.insights.values.allSatisfy { $0.sharpnessScore != nil })
            #expect(scans.duplicateGroups.map { $0.members.map(\.filename) } == [["original.jpg", "copy.jpg"]])

            let similar: Similar = try decode(
                core.findSimilarPhotos(
                    to: photos[0].filePath,
                    in: photos,
                    maxResults: 1,
                    minSimilarityPct: 0
                )
            )
            #expect(similar.matches.count == 1)

            try TestPicture.write(TestPicture.grid(cell: 16), to: files[1])
            let changed = try files.map(summary)
            #expect(
                try core.outdatedPhotos(changed.map(PhotoStamp.init), model: PhotoIndexer.model)
                    == [changed[1].filePath]
            )
            try await indexer.run(changed)
            let updated: Scans = try decode(core.callJSON("analyzeScans", changed))
            #expect(updated.duplicateGroups.isEmpty)
        }
    }

    @Test("Reads where a photo was taken, also when an older version analyzed it")
    func readsSettings() async throws {
        try await withFolder { folder in
            let core = makeSharedCore(in: folder)
            let file = folder.appendingPathComponent("photo.jpg")
            try TestPicture.write(TestPicture.stripes(width: 400), to: file)
            let photo = try summary(file)
            // The analysis of an older version, without the setting.
            let older = PhotoIndexer(core: core, patience: .seconds(60)) { photo, _, core in
                let scan = ScanIntelligenceEngine.scan(TestPicture.stripes(width: 400), faceRotationDeg: 0)
                let analysis = PhotoAnalysis(photo: PhotoStamp(photo), scan: scan, faces: [])
                try core.saveAnalyses([analysis], model: PhotoIndexer.model)
            }
            try await older.run([photo])
            #expect(try core.photosWithoutSetting([file.path]) == [file.path])
            try await PhotoIndexer(core: core).run([photo])
            #expect(try core.photosWithoutSetting([file.path]).isEmpty)

            let reading = try #require(SettingReader.read(file.path))
            #expect(reading.whole.count == 768 * 4 && reading.parts.count == 9 * 768 * 4)
            #expect(reading.picture.count == 128 * 128 * 3 && reading.people.count == 64 * 64)
            // The first stripe of the first row is the darkest, so rows and columns are in place.
            #expect(reading.picture[2] > 200 && reading.picture[0] < 40)
            #expect(SettingReader.read(folder.appendingPathComponent("none.jpg").path) == nil)
        }
    }

    @Test("A photo whose analysis never answers does not hold the pass forever", .timeLimit(.minutes(1)))
    func stopsWaiting() async throws {
        try await withFolder { folder in
            let core = makeSharedCore(in: folder)
            let files = (0..<6).map { folder.appendingPathComponent("\($0).jpg") }
            for file in files {
                try TestPicture.write(TestPicture.grid(cell: 16), to: file)
            }
            let photos = try files.map(summary)
            let never = DispatchSemaphore(value: 0)
            defer { never.signal() }
            let studied = OSAllocatedUnfairLock(initialState: [String]())
            let indexer = PhotoIndexer(core: core, patience: .milliseconds(300)) { photo, _, _ in
                studied.withLock { $0.append(photo.filename) }
                if photo.filename == "1.jpg" {
                    never.wait()
                }
                Thread.sleep(forTimeInterval: 0.1)
            }
            try await indexer.run(photos)
            // The other photos wait for the next pass, instead of being stuck behind this one.
            #expect(studied.withLock { $0.contains("1.jpg") && $0.count < 6 })
        }
    }

    @Test("Groups faces, recognizes named people and remembers refusals after a restart")
    func groupsPeople() async throws {
        try await withFolder { folder in
            let files = ["a.jpg", "b.jpg", "c.jpg"].map(folder.appendingPathComponent)
            for file in files {
                try TestPicture.write(TestPicture.grid(cell: 16), to: file)
            }
            var photos = try files.map(summary)
            var vector = [Float](repeating: 0.01, count: 512)
            vector[0] = 0.9
            let face = DetectedFace(
                x: 0.5,
                y: 0.4,
                width: 0.2,
                height: 0.2,
                embedding: Data(vector: FaceEmbeddingEngine.l2Normalize(vector))
            )
            let scan = PhotoScan(
                dhash: .max,
                rotationDeg: 0,
                ocrDateIso: nil,
                ocrDateRaw: nil,
                ocrText: nil,
                sceneTags: [],
                sharpness: 50,
                colorCast: "neutral",
                featurePrint: Data()
            )
            let model = FaceEmbeddingEngine.arcFaceModelID
            func people() throws -> People {
                let core = makeSharedCore(in: folder)
                return try decode(core.analyzePeople(in: photos, gallery: [], model: model))
            }

            let core = makeSharedCore(in: folder)
            let analyses = photos.map {
                PhotoAnalysis(photo: PhotoStamp($0), scan: scan, faces: [face])
            }
            try core.saveAnalyses(analyses, model: model)
            #expect(try people().groups.map(\.photoCount) == [3])

            photos[0].faceRegions = [
                FaceRegion(name: "Marie", x: 0.5, y: 0.4, width: 0.2, height: 0.2)
            ]
            let marie = try #require(try people().known.first)
            #expect(marie.personName == "Marie" && marie.photoCount == 2)

            let refused: [String: Int] = try core.call("dismissAISuggestions", ["keys": [marie.tiles[0][0].dismissKey]])
            #expect(refused == ["dismissedCount": 1])
            #expect(try people().known.map(\.photoCount) == [1])

            let stats: Stats = try decode(core.indexStats(model: model))
            #expect(stats.indexedPhotoCount == 3)
            #expect(stats.indexedFaceCount == 3)
            #expect(stats.dismissedSuggestionCount == 1)

            try core.forgetMissingPhotos(in: folder.path, existing: [files[0].path])
            try core.clearIndex()
            let cleared: Stats = try decode(core.indexStats(model: model))
            #expect(cleared.indexedPhotoCount == 0)
            #expect(cleared.dismissedSuggestionCount == 0)
        }
    }
}
