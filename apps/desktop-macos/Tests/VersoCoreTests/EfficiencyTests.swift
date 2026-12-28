import CoreServices
import Foundation
import Testing
@testable import VersoCore
@testable import VersoMetadata
@testable import VersoSystem

@Suite("Work that must stay small on large libraries")
struct EfficiencyTests {
    private func temporaryFolder() throws -> URL {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoEfficiency-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }

    private func setAge(_ seconds: TimeInterval, of url: URL) throws {
        let date = Date().addingTimeInterval(-seconds)
        try FileManager.default.setAttributes([.modificationDate: date], ofItemAtPath: url.path)
    }

    @Test("A leftover unfinished file stops being checked, until the folder changes again")
    func retriesEnd() {
        var schedule = RetrySchedule()
        var delays: [TimeInterval] = []
        while let delay = schedule.nextDelay(for: "/scans") {
            #expect(schedule.nextDelay(for: "/scans") == nil, "only one check can be planned at a time")
            schedule.begin("/scans")
            delays.append(delay)
        }
        #expect(delays.count == RetrySchedule.maximumAttempts)
        #expect(delays.starts(with: [0.75, 1.5, 3]))

        schedule.reset("/scans")
        #expect(schedule.nextDelay(for: "/scans") == 0.75)
    }

    @Test("Computes a folder again only when its content or settings change")
    func cachesFolders() throws {
        let folder = try temporaryFolder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let cache = DirectoryCache<String, Int>()
        var computed = 0
        func read(_ context: String) -> Int {
            cache.value(for: folder.path, context: context) { computed += 1; return computed }
        }

        // A folder that just changed is never trusted.
        #expect(read("a") == 1)
        #expect(read("a") == 2)
        try setAge(60, of: folder)
        #expect(read("a") == 3)
        #expect(read("a") == 3)
        #expect(read("b") == 4)
        try Data().write(to: folder.appendingPathComponent("new.jpg"))
        try setAge(30, of: folder)
        #expect(read("b") == 5)
    }

    @Test("Finds nested folders, and sees new ones after the first listing")
    func discoversSubfolders() throws {
        let root = try temporaryFolder()
        defer { try? FileManager.default.removeItem(at: root) }
        for path in ["1990s/1997", "1990s/1998", "2000s", ".hidden/x", "node_modules/y", "Album.app/z"] {
            try FileManager.default.createDirectory(
                at: root.appendingPathComponent(path), withIntermediateDirectories: true
            )
        }
        func found() -> [String] { FileSystemRenamer.discoverSubfolders(in: root.path, includeNested: true) }
        #expect(found() == ["1990s", "1990s/1997", "1990s/1998", "2000s"])

        try setAge(60, of: root.appendingPathComponent("1990s"))
        _ = found()
        try FileManager.default.createDirectory(
            at: root.appendingPathComponent("1990s/1999"), withIntermediateDirectories: true
        )
        #expect(found().contains("1990s/1999"))
    }

    @Test("Ignores tags and permissions, never a file change or lost events")
    func filtersEvents() {
        func concerns(_ flags: Int...) -> Bool {
            DirectoryTreeWatcher.concernsFolderContent(FSEventStreamEventFlags(flags.reduce(0, |)))
        }
        let isFile = kFSEventStreamEventFlagItemIsFile
        #expect(!concerns(isFile, kFSEventStreamEventFlagItemXattrMod))
        #expect(!concerns(isFile, kFSEventStreamEventFlagItemFinderInfoMod))
        #expect(concerns(isFile, kFSEventStreamEventFlagItemXattrMod, kFSEventStreamEventFlagItemCreated))
        #expect(concerns(isFile, kFSEventStreamEventFlagItemRenamed))
        #expect(concerns(kFSEventStreamEventFlagMustScanSubDirs))
    }

    @Test("Groups photos and faces through the shared core")
    func groupsThroughTheCore() {
        #expect(
            PhotoGrouping.similarHashes([0b0111, .max, 0b0001, 1 << 40], maxDistance: 2)
                == [PhotoGrouping.HashGroup(members: [0, 2, 3], minDistance: 2)]
        )
        #expect(PhotoGrouping.similarHashes([], maxDistance: 5).isEmpty)

        let groups = PhotoGrouping.similarFaces(
            embeddings: [[1, 0], [0, 1], [1, 0], [1, 0], []],
            photoPaths: ["a", "a", "b", "b", "c"],
            minimumAverage: 0.5,
            minimumSimilarity: 0.4
        )
        #expect(groups == [[0, 2], [1], [3], [4]])
    }

    @Test("Removes the thumbnails used the longest ago when the disk cache is full")
    func limitsThumbnails() throws {
        let folder = try temporaryFolder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let service = ThumbnailService(diskCacheDirectory: folder, diskLimitBytes: 1_000)
        let files = (0..<12).map { folder.appendingPathComponent("\($0).jpg") }
        for (index, file) in files.enumerated() {
            try Data(count: 100).write(to: file)
            try setAge(TimeInterval(1_000 - index), of: file)
        }
        service.removeOldestFromDisk()
        let kept = files.map { FileManager.default.fileExists(atPath: $0.path) }
        #expect(kept == [false, false, false, false] + [Bool](repeating: true, count: 8))
    }
}
