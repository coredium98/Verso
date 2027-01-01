import Foundation
import Testing
@testable import VersoMetadata
@testable import VersoSystem

@Suite("Watched folders on macOS")
@MainActor
struct WatchedFoldersTests {
    private struct Snapshot: Decodable {
        struct Rule: Decodable { let id: String }
        struct Rename: Decodable { let newFilename: String }
        let rules: [Rule]
        let recentActivity: [Rename]
    }

    private func inTemporaryFolder(_ body: (URL) async throws -> Void) async throws {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoWatched-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        try await body(folder)
    }

    private func names(_ folder: URL) throws -> [String] {
        try FileManager.default.contentsOfDirectory(atPath: folder.path).sorted()
    }

    private func waitUntil(_ condition: () throws -> Bool) async throws {
        for _ in 0..<200 where try !condition() {
            try await Task.sleep(for: .milliseconds(50))
        }
    }

    @Test("Numbers a photo as soon as it arrives, tells the interface, and undoes it")
    func numbersNewPhotos() async throws {
        try await inTemporaryFolder { base in
            let album = base.appendingPathComponent("Photos/Chalet", isDirectory: true)
            try FileManager.default.createDirectory(at: album, withIntermediateDirectories: true)
            try Data("old".utf8).write(to: album.appendingPathComponent("Chalet-1.jpg"))

            let folders = WatchedFolders(core: makeSharedCore(in: base))
            defer { folders.stop() }
            var latest: Snapshot?
            folders.onSnapshot = { latest = try? JSONDecoder().decode(Snapshot.self, from: Data($0.text.utf8)) }
            let id = try #require(await folders.add([album.deletingLastPathComponent()]))
            #expect(folders.folder(id)?.name == "Photos")

            try Data("new".utf8).write(to: album.appendingPathComponent("IMG_1.jpg"))
            // The list of the added folder can already show the photo, just before the state knows it.
            try await waitUntil { latest?.recentActivity.isEmpty == false && folders.state.hasRenames }
            #expect(try names(album) == ["Chalet-1.jpg", "Chalet-2.jpg"])
            #expect(latest?.recentActivity.map(\.newFilename) == ["Chalet-2.jpg"])
            #expect(folders.state.hasRenames)

            _ = try await folders.forwardChange("undoLatestBatch", payload: "{}")
            #expect(try names(album) == ["Chalet-1.jpg", "IMG_1.jpg"])
            #expect(!folders.state.hasRenames)
        }
    }

    @Test("Moves a photo by the path that its list gave, then undoes it")
    func movesListedPhotos() async throws {
        try await inTemporaryFolder { base in
            // Foundation shortens `/private/var`, which must not make the photo unknown.
            let photos = URL(fileURLWithPath: "/private" + base.path, isDirectory: true)
                .appendingPathComponent("Photos", isDirectory: true)
            let chalet = photos.appendingPathComponent("Chalet", isDirectory: true)
            let noel = photos.appendingPathComponent("Noël", isDirectory: true)
            for folder in [chalet, noel] {
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            }
            let photo = chalet.appendingPathComponent("Chalet-1.jpg")
            try TestPicture.write(TestPicture.grid(cell: 24), to: photo)
            let folders = WatchedFolders(core: makeSharedCore(in: base))
            defer { folders.stop() }
            let id = try #require(await folders.add([photos]))
            let listed = try #require(MediaMetadataInspector.fastSummary(fileURL: photo))
            #expect(listed.filePath == photo.path)

            let move = ["ruleID": id, "filePaths": [listed.filePath], "relativePath": "Noël"] as [String: Any]
            let payload = try JSONSerialization.data(withJSONObject: move)
            _ = try await folders.forwardChange("movePhotos", payload: String(decoding: payload, as: UTF8.self))
            #expect(try names(noel) == ["Noël-1.jpg"])
            _ = try await folders.forwardChange("undoLatestBatch", payload: "{}")
            #expect(try names(chalet) == ["Chalet-1.jpg"])
        }
    }

    @Test("Looks again at a photo whose copy ends later")
    func waitsForCopies() async throws {
        try await inTemporaryFolder { base in
            let album = base.appendingPathComponent("Album", isDirectory: true)
            try FileManager.default.createDirectory(at: album, withIntermediateDirectories: true)
            let folders = WatchedFolders(core: makeSharedCore(in: base))
            defer { folders.stop() }
            _ = try #require(await folders.add([album], targetMode: .directFolder))

            // An empty file is a copy that has not started. The other photo shows that Verso looked.
            let copy = album.appendingPathComponent("scan.jpg")
            try Data().write(to: copy)
            try Data("photo".utf8).write(to: album.appendingPathComponent("other.jpg"))
            try await waitUntil { try names(album).contains("Album-1.jpg") }
            #expect(try names(album) == ["Album-1.jpg", "scan.jpg"])

            let handle = try FileHandle(forWritingTo: copy)
            try handle.write(contentsOf: Data("scan".utf8))
            try handle.close()
            try await waitUntil { try names(album) == ["Album-1.jpg", "Album-2.jpg"] }
            #expect(try names(album) == ["Album-1.jpg", "Album-2.jpg"])
        }
    }

    @Test("Keeps the folders after a restart, and nothing is renamed during a pause")
    func keepsFoldersAndPauses() async throws {
        try await inTemporaryFolder { base in
            let album = base.appendingPathComponent("Album", isDirectory: true)
            try FileManager.default.createDirectory(at: album, withIntermediateDirectories: true)
            let first = WatchedFolders(core: makeSharedCore(in: base))
            let id = try #require(await first.add([album], targetMode: .directFolder))
            await first.change("setGlobalPause", ["paused": true])
            first.stop()

            let folders = WatchedFolders(core: makeSharedCore(in: base))
            defer { folders.stop() }
            #expect(folders.state.folders.map(\.id) == [id])
            #expect(folders.state.isGloballyPaused)
            try Data("new".utf8).write(to: album.appendingPathComponent("scan.jpg"))
            try await Task.sleep(for: .milliseconds(900))
            #expect(try names(album) == ["scan.jpg"])

            _ = try await folders.forwardChange("scanRuleNow", payload: #"{"ruleID":"\#(id)"}"#)
            #expect(try names(album) == ["Album-1.jpg"])
        }
    }
}
