import CoreServices
import Foundation
import Testing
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
