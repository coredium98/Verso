import AppKit
import Foundation
import Testing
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

    @Test("Opens each photo once, and again after an edit")
    func remembersMetadata() async throws {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoMetadataReader-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let core = makeSharedCore(in: folder)
        let reader = MetadataReader(core: core)
        let photo = folder.appendingPathComponent("été.jpg")
        try TestPicture.write(TestPicture.grid(cell: 16), to: photo)
        try writeMetadata(MediaMetadataPatch(city: "Montréal", people: ["Claire"]), to: photo, core: core)

        #expect(reader.known([(photo.path, "")]).map(\.metadataLoaded) == [false])
        let read = await reader.read([(photo.path, "")])
        #expect(read.first?.city == "Montréal")
        let gone = folder.appendingPathComponent("gone.jpg").path
        #expect(await reader.read([(gone, ""), (photo.path, "")]) == read)
        let afterRestart = MetadataReader(core: makeSharedCore(in: folder))
        #expect(afterRestart.known([(photo.path, "")]) == read)

        try writeMetadata(MediaMetadataPatch(city: "Québec"), to: photo, core: core)
        #expect(reader.known([(photo.path, "")]).first?.metadataLoaded == false)
        #expect(reader.readAgain([photo.path]).first?.city == "Québec")
        #expect(reader.known([(photo.path, "")]).first?.city == "Québec")
    }

    @Test("Passes to the core the texts that a person typed, as the interface sends them")
    func passesTypedTexts() throws {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoTypedTexts-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let core = makeSharedCore(in: folder)
        let photo = folder.appendingPathComponent("a.jpg")
        try TestPicture.write(TestPicture.grid(cell: 16), to: photo)
        try writeMetadata(MediaMetadataPatch(caption: "Au lac."), to: photo, core: core)

        let sent = #"{ "dateText": "vers 1962", "placeText": "Percé", "addedCaptions": ["Il pleuvait."] }"#
        let patch = try JSONDecoder().decode(MediaMetadataPatch.self, from: Data(sent.utf8))
        try writeMetadata(patch, to: photo, core: core)

        let written = MediaMetadataInspector.inspect(filePath: photo.path)
        #expect(written?.captureDateRaw == "1962:01:01 12:00:00")
        #expect(written?.city == "Percé")
        #expect(written?.caption?.hasPrefix("Au lac.\nIl pleuvait.\n") == true)
        #expect(written?.caption?.hasSuffix("1962") == true)
    }

    @Test("Reads what the .xmp file of a RAW photo says, and exports it")
    func readsSidecars() async throws {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoSidecar-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let core = makeSharedCore(in: folder)
        // macOS recognizes the picture by its content. Only the name makes it a RAW photo here.
        let photo = folder.appendingPathComponent("a.nef")
        try TestPicture.write(TestPicture.grid(cell: 16), to: photo)
        let original = try Data(contentsOf: photo)
        let patch = MediaMetadataPatch(exifDateString: "1978:07:21 12:00:00", city: "Québec", rating: 4)
        try writeMetadata(patch, to: photo, core: core)
        #expect(try Data(contentsOf: photo) == original)
        #expect(FileManager.default.fileExists(atPath: folder.appendingPathComponent("a.xmp").path))

        let reader = MetadataReader(core: core)
        let read = await reader.read([(photo.path, "")]).first
        #expect(read?.rating == 4)
        #expect(read?.city == "Québec")
        #expect(read?.captureDateRaw?.hasPrefix("1978:07:21") == true)
        #expect(reader.known([(photo.path, "")]).first == read)

        let exports = folder.appendingPathComponent("exports", isDirectory: true)
        for format in [PhotoExportOptions.Format.original, .jpeg] {
            let options = PhotoExportOptions(format: format, datesFiles: true)
            let result = PhotoExportEngine.export([photo.path], to: exports, options: options, core: core) { _ in }
            #expect(result.exportedCount == 1, "\(String(describing: result.firstFailure))")
        }
        #expect(FileManager.default.fileExists(atPath: exports.appendingPathComponent("a.xmp").path))
        let jpeg = exports.appendingPathComponent("a.jpg")
        let exported = MediaMetadataInspector.inspect(filePath: jpeg.path)
        #expect(exported?.rating == 4)
        #expect(exported?.city == "Québec")
        let date = try #require(jpeg.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate)
        #expect(Calendar.current.component(.year, from: date) == 1978)
    }

    @Test("The day of a scan is not the date of the photo")
    func ignoresScanDates() throws {
        let photo = FileManager.default.temporaryDirectory.appendingPathComponent("scan-\(UUID().uuidString).jpg")
        defer { try? FileManager.default.removeItem(at: photo) }
        let scanned = "2019:03:02 10:00:00"
        let details: [CFString: Any] = [
            kCGImagePropertyExifDictionary: [kCGImagePropertyExifDateTimeDigitized: scanned],
            kCGImagePropertyTIFFDictionary: [kCGImagePropertyTIFFDateTime: scanned],
        ]
        let file = try #require(CGImageDestinationCreateWithURL(photo as CFURL, "public.jpeg" as CFString, 1, nil))
        CGImageDestinationAddImage(file, TestPicture.grid(cell: 16), details as CFDictionary)
        #expect(CGImageDestinationFinalize(file))
        let found = MediaMetadataInspector.inspect(filePath: photo.path)
        #expect(found != nil && found?.captureDateRaw == nil)
    }

    @Test("Keywords are not people, zeros are not a date, and a date in XMP is one")
    func readsWhatOtherProgramsWrite() throws {
        let photo = FileManager.default.temporaryDirectory.appendingPathComponent("other-\(UUID().uuidString).jpg")
        defer { try? FileManager.default.removeItem(at: photo) }
        let details = CGImageMetadataCreateMutable()
        func set(_ path: String, _ value: CFTypeRef) {
            #expect(CGImageMetadataSetValueWithPath(details, nil, path as CFString, value))
        }
        func write() throws -> MediaMetadataSummary {
            let file = try #require(CGImageDestinationCreateWithURL(photo as CFURL, "public.jpeg" as CFString, 1, nil))
            CGImageDestinationAddImageAndMetadata(file, TestPicture.grid(cell: 16), details, nil)
            #expect(CGImageDestinationFinalize(file))
            return try #require(MediaMetadataInspector.inspect(filePath: photo.path))
        }
        set("dc:subject", ["vacances", "plage"] as CFArray)
        set("exif:DateTimeOriginal", "0000:00:00 00:00:00" as CFString)
        let unknown = try write()
        #expect(unknown.people.isEmpty && unknown.captureDateRaw == nil)

        CGImageMetadataRemoveTagWithPath(details, nil, "exif:DateTimeOriginal" as CFString)
        set("photoshop:DateCreated", "1974-07-12T21:30:00" as CFString)
        #expect(try write().captureDateRaw == "1974:07:12 21:30:00")
    }

    @Test("Reads the stars of a photo, and removes them")
    func readsStars() throws {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoStars-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let core = makeSharedCore(in: folder)
        let jpeg = folder.appendingPathComponent("a.jpg")
        try TestPicture.write(TestPicture.grid(cell: 16), to: jpeg)
        let psd = folder.appendingPathComponent("a.psd")
        let fixture = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .appendingPathComponent("../../../../crates/verso-core/fixtures/layers.psd")
        try FileManager.default.copyItem(at: fixture.standardizedFileURL, to: psd)
        let reader = MetadataReader(core: core)
        for photo in [jpeg, psd] {
            try writeMetadata(MediaMetadataPatch(rating: 5), to: photo, core: core)
            #expect(reader.readAgain([photo.path]).map(\.rating) == [5], "\(photo.lastPathComponent)")
            try writeMetadata(MediaMetadataPatch(rating: 0), to: photo, core: core)
            #expect(reader.readAgain([photo.path]).map(\.rating) == [nil], "\(photo.lastPathComponent)")
        }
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

    @Test("The times of the files are those of the index, so that an update analyzes nothing again")
    func keepsTheSameTimes() throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("VersoTimes-\(UUID().uuidString).jpg")
        try Data("photo".utf8).write(to: file)
        defer { try? FileManager.default.removeItem(at: file) }
        // Scans can be dated before 1970. The fractions are those that a disk really gives.
        for step in 0..<2000 {
            var times = [timespec](repeating: timespec(tv_sec: -900_000_000 + step * 1_350_017, tv_nsec: step * 499_979 % 1_000_000_000), count: 2)
            #expect(utimensat(AT_FDCWD, file.path, &times, 0) == 0)
            var url = file
            url.removeAllCachedResourceValues()
            let values = try url.resourceValues(forKeys: [.contentModificationDateKey, .totalFileSizeKey])
            let date = try #require(values.contentModificationDate)
            let state = MediaMetadataInspector.resolveFileURLAndCloudState(rawPath: file.path)
            #expect(state.modifiedAtUnixMs == Int64(date.timeIntervalSince1970 * 1000))
            #expect(state.fileSizeBytes == Int64(values.totalFileSize ?? 0) && !state.isCloudEvicted)
        }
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
