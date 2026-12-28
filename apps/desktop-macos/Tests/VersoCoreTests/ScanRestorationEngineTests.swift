import CoreGraphics
import Foundation
import ImageIO
import Testing
import UniformTypeIdentifiers
import VersoMetadata

@Suite("ScanRestorationEngine Multi-Print Flatbed Splitting & Vintage Color Restoration Real Tests")
struct ScanRestorationEngineTests {
    private func writeRGBPNG(width: Int, height: Int, url: URL, draw: (CGContext) -> Void) throws {
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: nil,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: width * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else {
            throw NSError(domain: "Test", code: 1)
        }
        draw(ctx)
        guard let cg = ctx.makeImage(),
              let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else {
            throw NSError(domain: "Test", code: 2)
        }
        CGImageDestinationAddImage(dest, cg, nil)
        #expect(CGImageDestinationFinalize(dest))
    }

    @Test("Splits a 2-photo flatbed scan into 2 separate JPEGs while preserving original master bytes")
    func splitsTwoPhotoFlatbedSheetPreservingMaster() async throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("verso-flatbed-split-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let sheetURL = tempDir.appendingPathComponent("flatbed_1979.png")
        try writeRGBPNG(width: 600, height: 360, url: sheetURL) { ctx in
            // White flatbed scanner bed
            ctx.setFillColor(red: 0.98, green: 0.98, blue: 0.98, alpha: 1.0)
            ctx.fill(CGRect(x: 0, y: 0, width: 600, height: 360))

            // Left paper photo
            ctx.setFillColor(red: 0.22, green: 0.44, blue: 0.68, alpha: 1.0)
            ctx.fill(CGRect(x: 36, y: 40, width: 220, height: 280))
            ctx.setFillColor(red: 0.85, green: 0.72, blue: 0.30, alpha: 1.0)
            ctx.fill(CGRect(x: 80, y: 120, width: 120, height: 110))

            // Right paper photo
            ctx.setFillColor(red: 0.62, green: 0.28, blue: 0.24, alpha: 1.0)
            ctx.fill(CGRect(x: 344, y: 40, width: 220, height: 280))
            ctx.setFillColor(red: 0.24, green: 0.58, blue: 0.34, alpha: 1.0)
            ctx.fill(CGRect(x: 390, y: 100, width: 130, height: 130))
        }

        let originalBytes = try Data(contentsOf: sheetURL)
        let res = try await BlockingWork.run {
            try ScanRestorationEngine.splitFlatbedScan(filePath: sheetURL.path)
        }

        #expect(res.detectedCount == 2)
        #expect(res.createdFiles.count == 2)
        #expect(res.masterPreserved)
        for path in res.createdFiles {
            #expect(FileManager.default.fileExists(atPath: path))
        }
        // Master file is 100% unchanged byte-for-byte
        #expect(try Data(contentsOf: sheetURL) == originalBytes)
    }

    @Test("Detects yellow vintage cast, renders Before/After preview, and saves restored copy without modifying master")
    func restoresVintageYellowCastNonDestructively() throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("verso-color-restore-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let vintageURL = tempDir.appendingPathComponent("tirage_1974.png")
        try writeRGBPNG(width: 240, height: 240, url: vintageURL) { ctx in
            // Faded warm-yellow vintage gradient (high R/G, crushed B)
            for y in 0..<240 {
                let t = CGFloat(y) / 240.0
                ctx.setFillColor(
                    red: 0.62 + 0.28 * t,
                    green: 0.56 + 0.25 * t,
                    blue: 0.24 + 0.16 * t,
                    alpha: 1.0
                )
                ctx.fill(CGRect(x: 0, y: y, width: 240, height: 1))
            }
        }

        let originalBytes = try Data(contentsOf: vintageURL)
        let preview = try ScanRestorationEngine.previewRestoration(filePath: vintageURL.path, strength: 0.8)
        #expect(preview.detectedCast == "warm_yellow")
        #expect(preview.beforeDataUrl.hasPrefix("data:image/jpeg;base64,"))
        #expect(preview.afterDataUrl.hasPrefix("data:image/jpeg;base64,"))
        #expect(preview.beforeDataUrl != preview.afterDataUrl)

        let saved = try ScanRestorationEngine.saveRestoredCopy(
            filePath: vintageURL.path,
            strength: 0.8,
            core: makeSharedCore(in: vintageURL.deletingLastPathComponent())
        )
        #expect(saved.masterPreserved)
        #expect(saved.outputPath.contains("_restored"))
        #expect(FileManager.default.fileExists(atPath: saved.outputPath))
        #expect(try Data(contentsOf: vintageURL) == originalBytes)
    }
}
