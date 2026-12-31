import CoreGraphics
import Foundation
import ImageIO
import Testing
@testable import VersoMetadata

@Suite("Photo scans")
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

        // The apostrophe marks the year, even when that number could be a day
        let marked = ScanIntelligenceEngine.parseFilmDateStamp(fromLines: ["'14 8 12"])
        #expect(marked?.isoDate == "2014-08-12")

        // A year to come was misread
        let next = Calendar(identifier: .gregorian).component(.year, from: Date()) + 1
        for toCome in ["\(next).08.14", "14.08.\(next)", "'\(next - 2000) 8 14"] {
            #expect(ScanIntelligenceEngine.parseFilmDateStamp(fromLines: [toCome]) == nil)
        }
        let now = ScanIntelligenceEngine.parseFilmDateStamp(fromLines: ["'\(next - 2001) 1 1"])
        #expect(now?.isoDate == "\(next - 1)-01-01")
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

        let outcomes = try makeSharedCore(in: tempDir)
            .rotatePhotos([jpgURL.path], degreesClockwise: 90, undoGroup: "rotation")
        #expect(outcomes.map(\.path) == [jpgURL.path])
        #expect(outcomes.first?.error == nil)

        let src = CGImageSourceCreateWithURL(jpgURL as CFURL, nil)!
        let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any]
        let updatedOrientation = (props?[kCGImagePropertyOrientation] as? Int)
            ?? ((props?[kCGImagePropertyTIFFDictionary] as? [CFString: Any])?[kCGImagePropertyTIFFOrientation] as? Int)
        #expect(updatedOrientation == 6)
    }

    @Test("Measures sharpness, yellowed colors and look-alike pictures")
    func describesPictures() async {
        let grid = TestPicture.grid(cell: 16)
        let yellowed = TestPicture.plain(red: 0.88, green: 0.78, blue: 0.42)

        let (sharp, copy, blurry) = await BlockingWork.run {
            (
                ScanIntelligenceEngine.scan(grid, faceRotationDeg: 0),
                ScanIntelligenceEngine.scan(TestPicture.resized(grid, to: 160), faceRotationDeg: 0),
                ScanIntelligenceEngine.scan(yellowed, faceRotationDeg: 90)
            )
        }

        #expect(sharp.sharpness > 75)
        #expect(blurry.sharpness < 5)
        #expect(blurry.colorCast == "warm_yellow")
        #expect(blurry.rotationDeg == 90)
        #expect(!sharp.featurePrint.isEmpty)
        #expect(sharp.featurePrint.count == blurry.featurePrint.count)

        let gradient = ScanIntelligenceEngine.computeDHash64(cgImage: TestPicture.stripes(width: 400))
        let smaller = ScanIntelligenceEngine.computeDHash64(cgImage: TestPicture.stripes(width: 160))
        let reversed = ScanIntelligenceEngine.computeDHash64(
            cgImage: TestPicture.stripes(width: 400, reversed: true)
        )
        #expect(TestPicture.differentBits(gradient, smaller) <= 2)
        #expect(TestPicture.differentBits(gradient, reversed) > 20)
        #expect(copy.dhash != nil)
    }
}
