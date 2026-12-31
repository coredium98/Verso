import CoreGraphics
import Foundation
import ImageIO
import Testing
import Vision
@testable import VersoMetadata

@Suite("Photo scans")
struct ScanIntelligenceTests {
    @Test("Reads the dates printed on photos with the shared core")
    func readsPrintedDates() {
        // Split across 2 Vision OCR boxes like 596295-005.tif: ["30", "7 95"]
        #expect(PhotoText.of(["30", "7 95"]).dateIso == "1995-07-30")
        #expect(PhotoText.of(["5 23 94"]).dateIso == "1994-05-23")
        #expect(PhotoText.of(["39 15 95"]) == PhotoText())
        #expect(PhotoText.of([]) == PhotoText())
        let note = PhotoText.of(["30 7 '95", "Été au \"lac\""])
        #expect(note == PhotoText(dateIso: "1995-07-30", dateRaw: "30 7 '95", story: "Été au \"lac\""))
    }

    @Test("Reads a date printed on a picture, along the edge too")
    func readsDatesOnPictures() async {
        let upright = TestPicture.printed("5 23 '94")
        let (lines, sideways) = await BlockingWork.run {
            (
                ScanIntelligenceEngine.textLines(upright),
                ScanIntelligenceEngine.textLines(TestPicture.turned(upright))
            )
        }
        #expect(PhotoText.of(lines).dateIso == "1994-05-23", "Read: \(lines)")
        #expect(PhotoText.of(sideways).dateIso == "1994-05-23", "Read: \(sideways)")
        for level: VNRequestTextRecognitionLevel in [.accurate, .fast] {
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = level
            request.recognitionLanguages = ["fr-FR", "en-US"]
            #expect(throws: Never.self) { try VNImageRequestHandler(cgImage: upright).perform([request]) }
            let read = (request.results ?? []).flatMap { $0.topCandidates(3).map { "\($0.string) \($0.confidence)" } }
            #expect(read.first?.hasPrefix("5 23") == true, "Level \(level.rawValue): \(read)")
        }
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
