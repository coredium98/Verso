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

    @Test("Computes Laplacian sharpness, classifies vintage yellow cast, prefers sharper duplicate master, and matches Vision scene feature prints in SQLite")
    func sharpnessColorCastAndVisualSimilarityPipeline() throws {
        let colorSpace = CGColorSpaceCreateDeviceRGB()

        func makeHighContrastGrid(width: Int, height: Int, cell: Int) -> CGImage {
            let ctx = CGContext(
                data: nil,
                width: width,
                height: height,
                bitsPerComponent: 8,
                bytesPerRow: width * 4,
                space: colorSpace,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            )!
            for y in stride(from: 0, to: height, by: cell) {
                for x in stride(from: 0, to: width, by: cell) {
                    let isLight = ((x / cell) + (y / cell)) % 2 == 0
                    if isLight {
                        ctx.setFillColor(red: 0.92, green: 0.95, blue: 0.98, alpha: 1.0)
                    } else {
                        ctx.setFillColor(red: 0.08, green: 0.12, blue: 0.18, alpha: 1.0)
                    }
                    ctx.fill(CGRect(x: x, y: y, width: cell, height: cell))
                }
            }
            return ctx.makeImage()!
        }

        func makeSoftGradient(width: Int, height: Int, rBias: CGFloat, gBias: CGFloat, bBias: CGFloat) -> CGImage {
            let ctx = CGContext(
                data: nil,
                width: width,
                height: height,
                bitsPerComponent: 8,
                bytesPerRow: width * 4,
                space: colorSpace,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            )!
            ctx.setFillColor(red: rBias, green: gBias, blue: bBias, alpha: 1.0)
            ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
            return ctx.makeImage()!
        }

        let sharpImg = makeHighContrastGrid(width: 256, height: 256, cell: 16)
        let softImg = makeSoftGradient(width: 256, height: 256, rBias: 0.55, gBias: 0.54, bBias: 0.53)
        let yellowVintageImg = makeSoftGradient(width: 256, height: 256, rBias: 0.88, gBias: 0.78, bBias: 0.42)

        let sharpScore = ScanIntelligenceEngine.computeSharpnessScore(cgImage: sharpImg)
        let softScore = ScanIntelligenceEngine.computeSharpnessScore(cgImage: softImg)
        #expect(sharpScore > 75.0)
        #expect(softScore < 5.0)
        #expect(sharpScore > softScore + 60.0)

        let detectedCast = ScanRestorationEngine.classifyColorCast(cgImage: yellowVintageImg)
        #expect(detectedCast == "warm_yellow")

        // Real Apple Vision VNGenerateImageFeaturePrintRequest on two visually similar grid scenes vs a distinct gradient
        let fpA = ScanIntelligenceEngine.extractFeaturePrint(cgImage: sharpImg)
        let fpB = ScanIntelligenceEngine.extractFeaturePrint(cgImage: makeHighContrastGrid(width: 256, height: 256, cell: 18))
        let fpC = ScanIntelligenceEngine.extractFeaturePrint(cgImage: yellowVintageImg)
        #expect(!fpA.isEmpty)
        #expect(fpA.count == fpB.count)
        let simAB = FaceEmbeddingEngine.cosineSimilarity(fpA, fpB)
        let simAC = FaceEmbeddingEngine.cosineSimilarity(fpA, fpC)
        #expect(simAB > simAC)

        // Verify SQLite WAL persists sharpnessScore, detectedColorCast, and featurePrint blob cleanly + clears rotation
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("verso-ai-v17-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let db = VersoIndexDB(databaseURL: tempDir.appendingPathComponent("index.sqlite"))
        let rowA = IndexedMediaRow(
            filePath: "/album/scene_a.jpg",
            fileSize: 220_000,
            mtimeMs: 1_700_000_000_000,
            dhash: 0x0102_0304_0506_0708,
            suggestedRotationDeg: 90,
            sceneTags: ["outdoor"],
            sharpnessScore: sharpScore,
            detectedColorCast: "neutral",
            featurePrint: fpA
        )
        let rowB = IndexedMediaRow(
            filePath: "/album/scene_b.jpg",
            fileSize: 240_000,
            mtimeMs: 1_700_000_000_000,
            dhash: 0x0102_0304_0506_0708,
            suggestedRotationDeg: 0,
            sceneTags: ["outdoor"],
            sharpnessScore: softScore,
            detectedColorCast: "warm_yellow",
            featurePrint: fpB
        )
        let rowC = IndexedMediaRow(
            filePath: "/album/other_c.jpg",
            fileSize: 210_000,
            mtimeMs: 1_700_000_000_000,
            dhash: 0xF0E0_D0C0_B0A0_9080,
            suggestedRotationDeg: 0,
            sceneTags: ["indoor"],
            sharpnessScore: 42.0,
            detectedColorCast: "warm_yellow",
            featurePrint: fpC
        )
        db.upsertPhotoBatch([(rowA, []), (rowB, []), (rowC, [])])

        let loaded = db.lookupMedia(forPaths: [rowA.filePath, rowB.filePath, rowC.filePath])
        #expect(loaded[rowA.filePath]?.sharpnessScore == sharpScore)
        #expect(loaded[rowB.filePath]?.detectedColorCast == "warm_yellow")
        #expect(loaded[rowA.filePath]?.featurePrint.count == fpA.count)

        // Duplicate ranking prefers sharper photo (scene_a.jpg) over blurry same-resolution JPEG even with slightly smaller byte size
        let photos: [MediaMetadataSummary] = [
            MediaMetadataSummary(
                filePath: rowA.filePath,
                filename: "scene_a.jpg",
                mediaKind: .photo,
                fileSizeBytes: 220_000,
                pixelWidth: 1200,
                pixelHeight: 900,
                captureDateRaw: "1985:07:14 12:00:00",
                relativeFolder: "1985"
            ),
            MediaMetadataSummary(
                filePath: rowB.filePath,
                filename: "scene_b.jpg",
                mediaKind: .photo,
                fileSizeBytes: 240_000,
                pixelWidth: 1200,
                pixelHeight: 900,
                relativeFolder: "1985"
            ),
            MediaMetadataSummary(
                filePath: rowC.filePath,
                filename: "other_c.jpg",
                mediaKind: .photo,
                fileSizeBytes: 210_000,
                pixelWidth: 1200,
                pixelHeight: 900,
                relativeFolder: "1985"
            ),
        ]

        let analysis = ScanIntelligenceEngine.buildAnalysis(
            localPhotos: photos,
            mediaRows: loaded,
            dismissedKeys: []
        )
        #expect(analysis.duplicateGroups.count == 1)
        #expect(analysis.duplicateGroups[0].members[0].filename == "scene_a.jpg")
        #expect(analysis.duplicateGroups[0].members[0].isRecommendedMaster == true)
        #expect(analysis.duplicateGroups[0].members[0].sharpnessScore == sharpScore)
        #expect(analysis.insights[rowB.filePath]?.detectedColorCast == "warm_yellow")

        // Visual similarity query finds scene_b.jpg from anchor scene_a.jpg strictly from SQLite
        let similar = ScanIntelligenceEngine.findVisuallySimilar(
            anchorFilePath: rowA.filePath,
            items: photos,
            indexDB: db,
            maxResults: 10,
            minSimilarityPct: 50
        )
        #expect(similar.matches.first?.filePath == rowB.filePath)
        #expect(similar.matches.first?.hasDate == false)

        // Clearing suggested rotation resets SQLite row immediately
        db.clearSuggestedRotation(forPaths: [rowA.filePath])
        let afterClear = db.lookupMedia(forPaths: [rowA.filePath])
        #expect(afterClear[rowA.filePath]?.suggestedRotationDeg == 0)
    }
}
