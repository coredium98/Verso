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

        try MediaMetadataWriter.apply(patch, toFilePath: fileURL.path)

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

        let thumb = MediaMetadataWriter.createThumbnailJPEG(forFilePath: fileURL.path, maxPixelSize: 64)
        #expect((thumb?.count ?? 0) > 100)
    }
}
