import AppKit
import Testing
@testable import VersoApp
@testable import VersoMetadata

/// Analyzes clones of the photos in a separate index. The originals are only read.
@MainActor
struct MeasurePhotos {
    @Test(.enabled(if: ProcessInfo.processInfo.environment["VERSO_PHOTOS"] != nil), .timeLimit(.minutes(30)))
    func analyze() async throws {
        let environment = ProcessInfo.processInfo.environment
        let source = URL(fileURLWithPath: environment["VERSO_PHOTOS"]!).resolvingSymlinksInPath()
        let work = URL(fileURLWithPath: environment["VERSO_TRIAL"]!).resolvingSymlinksInPath()
        let album = work.appendingPathComponent("Album/Photos")
        let files = FileManager.default
        try files.createDirectory(at: album, withIntermediateDirectories: true)
        let kinds: Set = ["jpg", "jpeg", "heic", "png", "tif", "tiff"]
        var count = 0
        let found = (files.enumerator(at: source, includingPropertiesForKeys: nil)?.allObjects ?? []).compactMap { $0 as? URL }
        for file in found.sorted(by: { $0.path.localizedStandardCompare($1.path) == .orderedAscending }) where kinds.contains(file.pathExtension.lowercased()) {
            // The number keeps two photos of different folders apart. copyItem makes a clone.
            count += 1
            try files.copyItem(at: file, to: album.appendingPathComponent(String(format: "%05d.", count) + file.pathExtension.lowercased()))
            // The order of the names is the order of the source, like a roll that was scanned.
        }
        print("COPIED", count)
        let daemon = DaemonController(directory: work.appendingPathComponent("Support"))
        defer { daemon.shutdown() }
        await daemon.folders.change("setGlobalPause", ["paused": true])
        let added = await daemon.folders.add([work.appendingPathComponent("Album")], targetMode: .subfolders)
        let ruleID = try #require(added)
        let clock = ContinuousClock(), start = clock.now
        let media = await daemon.photos.list(ruleID: ruleID, subfolder: nil, recursive: true, fastOnly: false)
        _ = try await daemon.photoIndex.analyzePeople(ruleID: ruleID, subfolder: nil, analyzeFirst: true)
        print("ANALYZED", "media \(media.count)", clock.now - start)
    }
}
