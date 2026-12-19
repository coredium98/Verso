import CoreGraphics
import Foundation
import ImageIO
import Testing
import VersoCore
import VersoMetadata

@Suite("ScanIntelligenceEngine & Lossless Rotation Real Tests")
struct ScanIntelligenceTests {
    @Test("Parses 35mm/APS analog quartz date stamps accurately across split OCR boxes and rejects invalid calendar dates")
    func parsesAnalogFilmDateStamps() {
        // Split across 2 Vision OCR boxes like 596295-005.tif: ["30", "7 95"]
        let split = ScanIntelligenceEngine.parseFilmDateStamp(fromLines: ["30", "7 95"])
        #expect(split?.isoDate == "1995-07-30")

        let apostropheDayFirst = ScanIntelligenceEngine.parseFilmDateStamp(fromLines: ["30 7 '95"])
        #expect(apostropheDayFirst?.isoDate == "1995-07-30")

        let apostropheYearFirst = ScanIntelligenceEngine.parseFilmDateStamp(fromLines: ["'85 8 14"])
        #expect(apostropheYearFirst?.isoDate == "1985-08-14")

        let dottedFourDigit = ScanIntelligenceEngine.parseFilmDateStamp(fromLines: ["1978.09.12"])
        #expect(dottedFourDigit?.isoDate == "1978-09-12")

        // Invalid calendar day/month must never produce a suggestion
        let invalid = ScanIntelligenceEngine.parseFilmDateStamp(fromLines: ["39 15 95"])
        #expect(invalid == nil)
    }

    @Test("Pairs _verso back-of-photo OCR text, detects visual duplicates preferring lossless TIFF master, and honors dismissals")
    func pairsVersoTextAndDetectsPerceptualDuplicates() {
        let colorSpace = CGColorSpaceCreateDeviceRGB()

        func makePatternImage(width: Int, height: Int, variant: Int) -> CGImage {
            let ctx = CGContext(
                data: nil,
                width: width,
                height: height,
                bitsPerComponent: 8,
                bytesPerRow: width * 4,
                space: colorSpace,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            )!
            for col in 0..<8 {
                let lum = variant == 0 ? CGFloat(col) / 7.0 : CGFloat(7 - col) / 7.0
                ctx.setFillColor(red: lum, green: lum * 0.8, blue: 1.0 - lum, alpha: 1.0)
                let sliceW = CGFloat(width) / 8.0
                ctx.fill(CGRect(x: CGFloat(col) * sliceW, y: 0, width: sliceW, height: CGFloat(height)))
            }
            return ctx.makeImage()!
        }

        let masterTifImg = makePatternImage(width: 400, height: 300, variant: 0)
        let copyJpgImg = makePatternImage(width: 160, height: 120, variant: 0)
        let distinctImg = makePatternImage(width: 400, height: 300, variant: 1)

        let hashMaster = ScanIntelligenceEngine.computeDHash64(cgImage: masterTifImg)!
        let hashCopy = ScanIntelligenceEngine.computeDHash64(cgImage: copyJpgImg)!
        let hashDistinct = ScanIntelligenceEngine.computeDHash64(cgImage: distinctImg)!

        #expect(ScanIntelligenceEngine.hammingDistance(hashMaster, hashCopy) <= 2)
        #expect(ScanIntelligenceEngine.hammingDistance(hashMaster, hashDistinct) > 20)

        let photos: [MediaMetadataSummary] = [
            MediaMetadataSummary(
                filePath: "/scans/Vacance - 001.tif",
                filename: "Vacance - 001.tif",
                mediaKind: .photo,
                fileSizeBytes: 70_000_000,
                pixelWidth: 4064,
                pixelHeight: 5839,
                relativeFolder: "1985",
                modifiedAtUnixMs: 1_700_000_000_000,
                isCloudEvicted: false,
                metadataLoaded: true
            ),
            MediaMetadataSummary(
                filePath: "/scans/Vacance - 001_copy.jpg",
                filename: "Vacance - 001_copy.jpg",
                mediaKind: .photo,
                fileSizeBytes: 950_000,
                pixelWidth: 1200,
                pixelHeight: 1724,
                relativeFolder: "1985",
                modifiedAtUnixMs: 1_700_000_000_000,
                isCloudEvicted: false,
                metadataLoaded: true
            ),
            MediaMetadataSummary(
                filePath: "/scans/Vacance - 001_verso.tif",
                filename: "Vacance - 001_verso.tif",
                mediaKind: .photo,
                fileSizeBytes: 30_000_000,
                pixelWidth: 2000,
                pixelHeight: 2800,
                relativeFolder: "1985",
                modifiedAtUnixMs: 1_700_000_000_000,
                isCloudEvicted: false,
                metadataLoaded: true
            ),
        ]

        let mediaRows: [String: IndexedMediaRow] = [
            "/scans/Vacance - 001.tif": IndexedMediaRow(
                filePath: "/scans/Vacance - 001.tif",
                fileSize: 70_000_000,
                mtimeMs: 1_700_000_000_000,
                dhash: hashMaster,
                suggestedRotationDeg: 90,
                ocrDateISO: "1985-08-14",
                ocrDateRaw: "'85 8 14",
                ocrText: nil,
                sceneTags: ["beach", "umbrella"]
            ),
            "/scans/Vacance - 001_copy.jpg": IndexedMediaRow(
                filePath: "/scans/Vacance - 001_copy.jpg",
                fileSize: 950_000,
                mtimeMs: 1_700_000_000_000,
                dhash: hashCopy
            ),
            "/scans/Vacance - 001_verso.tif": IndexedMediaRow(
                filePath: "/scans/Vacance - 001_verso.tif",
                fileSize: 30_000_000,
                mtimeMs: 1_700_000_000_000,
                dhash: hashDistinct,
                ocrText: "Souvenir du chalet avec Grand-Maman"
            ),
        ]

        let analysis = ScanIntelligenceEngine.buildAnalysis(
            localPhotos: photos,
            mediaRows: mediaRows,
            dismissedKeys: []
        )

        let frontInsight = analysis.insights["/scans/Vacance - 001.tif"]
        #expect(frontInsight?.suggestedDateISO == "1985-08-14")
        #expect(frontInsight?.suggestedStoryText == "Souvenir du chalet avec Grand-Maman")
        #expect(frontInsight?.suggestedRotationDeg == 90)

        #expect(analysis.duplicateGroups.count == 1)
        #expect(analysis.duplicateGroups[0].members.count == 2)
        #expect(analysis.duplicateGroups[0].members[0].filename == "Vacance - 001.tif")
        #expect(analysis.duplicateGroups[0].members[0].isRecommendedMaster == true)
        #expect(analysis.duplicateGroups[0].members[1].isRecommendedMaster == false)

        // Dismissing the OCR date removes only the date suggestion while preserving verso text
        let dismissed = ScanIntelligenceEngine.buildAnalysis(
            localPhotos: photos,
            mediaRows: mediaRows,
            dismissedKeys: [ScanIntelligenceEngine.makeDateDismissKey(filePath: "/scans/Vacance - 001.tif")]
        )
        #expect(dismissed.insights["/scans/Vacance - 001.tif"]?.suggestedDateISO == nil)
        #expect(dismissed.insights["/scans/Vacance - 001.tif"]?.suggestedStoryText == "Souvenir du chalet avec Grand-Maman")
    }

    @Test("Losslessly rotates real JPEG EXIF orientation tag without pixel re-encoding")
    func losslessExifRotationRoundTrip() throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("verso-rot-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let jpgURL = tempDir.appendingPathComponent("scan.jpg")
        let ctx = CGContext(
            data: nil,
            width: 80,
            height: 50,
            bitsPerComponent: 8,
            bytesPerRow: 80 * 4,
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        )!
        ctx.setFillColor(red: 0.4, green: 0.6, blue: 0.8, alpha: 1.0)
        ctx.fill(CGRect(x: 0, y: 0, width: 80, height: 50))
        let img = ctx.makeImage()!
        let dest = CGImageDestinationCreateWithURL(jpgURL as CFURL, "public.jpeg" as CFString, 1, nil)!
        CGImageDestinationAddImage(dest, img, nil)
        #expect(CGImageDestinationFinalize(dest))

        let prev = try MediaMetadataWriter.rotateLossless(filePath: jpgURL.path, degreesClockwise: 90)
        #expect(prev == 1)

        let src = CGImageSourceCreateWithURL(jpgURL as CFURL, nil)!
        let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any]
        let updatedOrientation = (props?[kCGImagePropertyOrientation] as? Int)
            ?? ((props?[kCGImagePropertyTIFFDictionary] as? [CFString: Any])?[kCGImagePropertyTIFFOrientation] as? Int)
        #expect(updatedOrientation == 6)
    }
}
