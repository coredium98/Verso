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
}
