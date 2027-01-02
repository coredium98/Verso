import AppKit
import Foundation
import Testing
@testable import VersoApp
@testable import VersoMetadata
@testable import VersoSystem

@MainActor
@Suite("Work that waits for nobody", .serialized)
struct EnergyTests {
    private static let pluggedIn = PowerState(isOnBattery: false, isHot: false, savesEnergy: false)
    private static let onBattery = PowerState(isOnBattery: true, isHot: false, savesEnergy: false)
    private static let hot = PowerState(isOnBattery: false, isHot: true, savesEnergy: false)

    @Test("Background work waits for the power, and for a Mac that is too warm")
    func knowsWhenToWait() {
        #expect(Self.pluggedIn.wait(usesBattery: false) == nil)
        #expect(Self.onBattery.wait(usesBattery: false) == .power)
        #expect(Self.onBattery.wait(usesBattery: true) == nil)
        #expect(Self.hot.wait(usesBattery: true) == .cooling)
    }

    private func withPhotos(_ count: Int, _ body: (URL, DaemonController, PhotoIndexController) async throws -> Void) async throws {
        let base = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoEnergy-\(UUID().uuidString)", isDirectory: true)
        let folder = base.appendingPathComponent("Archive", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: base) }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        for number in 0..<count {
            try TestPicture.write(TestPicture.grid(cell: 16), to: folder.appendingPathComponent("\(number).jpg"))
        }
        let daemon = DaemonController(directory: base.appendingPathComponent("Support"))
        defer { daemon.shutdown() }
        await daemon.folders.change("setGlobalPause", ["paused": true])
        // The Mac of the person who runs the tests can be on battery.
        daemon.photoIndex.follow(Self.pluggedIn)
        try await body(folder, daemon, daemon.photoIndex)
    }

    @Test("The analysis waits on battery, goes on when the person asks, and when the Mac is plugged in")
    func waitsForPower() async throws {
        try await withPhotos(6) { folder, daemon, index in
            index.follow(Self.onBattery)
            _ = await daemon.folders.add([folder])
            index.start()
            try await until { index.progress.waitsFor == .power }
            #expect(index.progress.totalCount == 6)
            #expect(!index.progress.isIndexing)
            // Another change does not wake the analysis.
            let processed = index.progress.processedCount
            index.start()
            try await Task.sleep(for: .milliseconds(600))
            #expect(index.progress.processedCount == processed)

            index.useBattery()
            #expect(index.progress.waitsFor == nil)
            try await until { index.progress.processedCount == 6 }
            index.follow(Self.pluggedIn)
            #expect(index.progress.waitsFor == nil)
        }
        try await withPhotos(3) { folder, daemon, index in
            index.follow(Self.onBattery)
            _ = await daemon.folders.add([folder])
            index.start()
            try await until { index.progress.waitsFor == .power }
            index.follow(Self.pluggedIn)
            try await until { index.progress.processedCount == 3 }
        }
    }

    @Test("The screens count again once at the end, and never when there was nothing to analyze")
    func tellsDiscoveriesOnce() async throws {
        try await withPhotos(5) { folder, daemon, index in
            var count = 0
            index.discoveries.add { count += 1 }
            _ = await daemon.folders.add([folder])
            index.start()
            try await until { index.progress.processedCount == 5 && !index.progress.isIndexing && count > 0 }
            #expect(count == 1)
            index.start()
            try await Task.sleep(for: .seconds(1))
            #expect(count == 1)
        }
    }

    @Test("A photo that arrives is analyzed, without opening Verso again")
    func analyzesNewPhotos() async throws {
        try await withPhotos(1) { folder, daemon, index in
            _ = await daemon.folders.add([folder])
            index.start()
            try await until { index.progress.processedCount == 1 }
            try TestPicture.write(TestPicture.stripes(width: 300), to: folder.appendingPathComponent("new.jpg"))
            for _ in 0..<3 where index.progress.processedCount != 2 {
                try? await Task.sleep(for: .seconds(2))
            }
            try await until { index.progress.processedCount == 2 }
        }
    }

    @Test("A hidden grid leaves the window, and comes back where it was")
    func hidesTheGrid() async throws {
        try await withArchive(["a.jpg", "b.jpg"]) { archive in
            let grid = try #require(find(PhotoCollectionView.self, in: archive.controller.window?.contentView))
            archive.controller.selectTab(.overview)
            #expect(grid.window == nil)
            archive.controller.selectTab(.studio)
            #expect(grid.window === archive.controller.window)
            try await until { grid.visibleRect.width > 0 }
        }
    }
}
