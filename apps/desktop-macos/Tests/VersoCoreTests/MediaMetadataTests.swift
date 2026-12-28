import AppKit
import Foundation
import Testing
@testable import VersoCore
@testable import VersoMetadata

@Suite("MediaMetadataInspector Tests")
struct MediaMetadataTests {
    @Test("Inspects real PNG image dimensions and byte size without keeping image buffers alive")
    func inspectGeneratedPNG() throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoMetaTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        guard let rep = NSBitmapImageRep(
            bitmapDataPlanes: nil,
            pixelsWide: 64,
            pixelsHigh: 48,
            bitsPerSample: 8,
            samplesPerPixel: 4,
            hasAlpha: true,
            isPlanar: false,
            colorSpaceName: .deviceRGB,
            bytesPerRow: 0,
            bitsPerPixel: 0
        ), let pngData = rep.representation(using: .png, properties: [:]) else {
            Issue.record("Failed to synthesize PNG test data")
            return
        }

        let fileURL = tempDir.appendingPathComponent("Batch-1.png")
        try pngData.write(to: fileURL)

        let summary = MediaMetadataInspector.inspect(filePath: fileURL.path)
        #expect(summary != nil)
        #expect(summary?.mediaKind == .photo)
        #expect(summary?.pixelWidth == 64)
        #expect(summary?.pixelHeight == 48)
        #expect((summary?.fileSizeBytes ?? 0) > 0)
    }

    @Test("Writes and reads back pre-1970 EXIF date, GPS, IPTC location, caption, and people losslessly on JPEG")
    func writeAndReadBackHistoricalMetadata() throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoMetaWrite-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        guard let rep = NSBitmapImageRep(
            bitmapDataPlanes: nil,
            pixelsWide: 80,
            pixelsHigh: 60,
            bitsPerSample: 8,
            samplesPerPixel: 3,
            hasAlpha: false,
            isPlanar: false,
            colorSpaceName: .deviceRGB,
            bytesPerRow: 0,
            bitsPerPixel: 0
        ), let jpgData = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.9]) else {
            Issue.record("Failed to synthesize JPEG test data")
            return
        }

        let fileURL = tempDir.appendingPathComponent("Archive-1.jpg")
        try jpgData.write(to: fileURL)

        let patch = MediaMetadataPatch(
            exifDateString: "1954:06:15 12:00:00",
            iptcDateString: "19540615",
            gps: GPSCoordinate(latitude: 46.8139, longitude: -71.2080),
            city: "Québec",
            state: "Québec",
            country: "Canada",
            sublocation: "Vieux-Québec",
            caption: "Photo de famille été 1954",
            people: ["Jeanne", "Paul"],
            faceRegions: [
                FaceRegion(id: "f1", name: "Jeanne", x: 0.35, y: 0.42, width: 0.18, height: 0.24, source: "vision"),
                FaceRegion(id: "f2", name: "Paul", x: 0.68, y: 0.40, width: 0.16, height: 0.22, source: "manual"),
            ]
        )

        try writeMetadata(patch, to: fileURL, core: makeSharedCore(in: tempDir))

        let inspected = MediaMetadataInspector.inspect(filePath: fileURL.path)
        #expect(inspected?.captureDateRaw == "1954:06:15 12:00:00")
        #expect(inspected?.city == "Québec")
        #expect(inspected?.country == "Canada")
        #expect(inspected?.sublocation == "Vieux-Québec")
        #expect(inspected?.caption == "Photo de famille été 1954")
        #expect(inspected?.people == ["Jeanne", "Paul"])
        #expect(inspected?.faceRegions.count == 2)
        #expect(inspected?.faceRegions.first?.name == "Jeanne")
        #expect(abs((inspected?.faceRegions.first?.x ?? 0) - 0.35) < 0.001)
        #expect(inspected?.faceRegions.last?.name == "Paul")
        #expect(abs((inspected?.gps?.latitude ?? 0) - 46.8139) < 0.001)
        #expect(abs((inspected?.gps?.longitude ?? 0) - (-71.2080)) < 0.001)

        let thumb = ThumbnailEncoder.createThumbnailJPEG(forFilePath: fileURL.path, maxPixelSize: 64)
        #expect((thumb?.count ?? 0) > 100)
    }

    @Test("MetadataCache persists to disk, hits on matching (size, mtime), and invalidates on file change")
    func metadataCacheRoundTripAndInvalidation() throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoCacheTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let cacheFile = tempDir.appendingPathComponent("meta-cache.json")
        let cache = MetadataCache(cacheFileURL: cacheFile)

        let item = MediaMetadataSummary(
            filePath: "/Archive/1980/Scan-001.tif",
            filename: "Scan-001.tif",
            mediaKind: .photo,
            fileSizeBytes: 68_157_440,
            pixelWidth: 4064,
            pixelHeight: 5839,
            captureDateRaw: "1980:07:14 12:00:00",
            city: "Montréal",
            people: ["Claire"],
            modifiedAtUnixMs: 1_700_000_000_000,
            isCloudEvicted: false,
            metadataLoaded: true
        )
        cache.store(item)
        cache.flushSynchronously()

        // Reload from disk into a fresh MetadataCache instance
        let reloaded = MetadataCache(cacheFileURL: cacheFile)
        let hit = reloaded.lookup(
            filePath: "/Archive/1980/Scan-001.tif",
            fileSizeBytes: 68_157_440,
            modifiedAtUnixMs: 1_700_000_000_000,
            relativeFolder: "1980s/Vacances"
        )
        #expect(hit?.city == "Montréal")
        #expect(hit?.relativeFolder == "1980s/Vacances")

        // Mtime change must miss cache
        let missMtime = reloaded.lookup(
            filePath: "/Archive/1980/Scan-001.tif",
            fileSizeBytes: 68_157_440,
            modifiedAtUnixMs: 1_700_000_005_000
        )
        #expect(missMtime == nil)

        // Explicit invalidation must remove entry
        reloaded.invalidate(filePath: "/Archive/1980/Scan-001.tif")
        let afterInvalidate = reloaded.lookup(
            filePath: "/Archive/1980/Scan-001.tif",
            fileSizeBytes: 68_157_440,
            modifiedAtUnixMs: 1_700_000_000_000
        )
        #expect(afterInvalidate == nil)
    }

    @Test("Detects legacy .icloud placeholder stubs as cloud-evicted without reading image data")
    func icloudStubFastSummary() throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoICloudTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        #expect(MediaMetadataInspector.extractICloudStubRealName(".596295-004.tif.icloud") == "596295-004.tif")
        #expect(MediaMetadataInspector.extractICloudStubRealName(".DS_Store") == nil)
        #expect(MediaMetadataInspector.extractICloudStubRealName("596295-004.tif") == nil)

        let stubURL = tempDir.appendingPathComponent(".596295-004.tif.icloud")
        try Data("plist-stub".utf8).write(to: stubURL)

        let fast = MediaMetadataInspector.fastSummary(fileURL: stubURL, relativeFolder: "1995 - Été")
        #expect(fast != nil)
        #expect(fast?.filename == "596295-004.tif")
        #expect(fast?.isCloudEvicted == true)
        #expect(fast?.metadataLoaded == true)
        #expect(fast?.relativeFolder == "1995 - Été")
    }

    @Test("ThumbnailService buckets Retina sizes predictably and caches JPEGs on disk")
    func thumbnailServiceDiskCache() async throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoThumbTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        #expect(ThumbnailService.bucketPixelSize(96) == 128)
        #expect(ThumbnailService.bucketPixelSize(360) == 384)
        #expect(ThumbnailService.bucketPixelSize(1800) == 2048)

        guard let rep = NSBitmapImageRep(
            bitmapDataPlanes: nil,
            pixelsWide: 120,
            pixelsHigh: 90,
            bitsPerSample: 8,
            samplesPerPixel: 3,
            hasAlpha: false,
            isPlanar: false,
            colorSpaceName: .deviceRGB,
            bytesPerRow: 0,
            bitsPerPixel: 0
        ), let jpgData = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.85]) else {
            Issue.record("Failed to create test JPEG")
            return
        }

        let imgURL = tempDir.appendingPathComponent("Sample.jpg")
        try jpgData.write(to: imgURL)
        let cacheDir = tempDir.appendingPathComponent("DiskThumbs", isDirectory: true)
        let service = ThumbnailService(diskCacheDirectory: cacheDir)

        let first = await service.thumbnailJPEG(forFilePath: imgURL.path, mtimeHint: 123_456, requestedSize: 200)
        #expect((first?.count ?? 0) > 100)

        // Fresh ThumbnailService pointing to same disk directory must hit L2 disk cache even if source file is removed
        try FileManager.default.removeItem(at: imgURL)
        let coldService = ThumbnailService(diskCacheDirectory: cacheDir)
        let fromDisk = await coldService.thumbnailJPEG(forFilePath: imgURL.path, mtimeHint: 123_456, requestedSize: 200)
        #expect(fromDisk == first)
    }
}
