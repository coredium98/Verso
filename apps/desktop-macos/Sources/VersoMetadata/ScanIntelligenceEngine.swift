import CoreGraphics
import Foundation
import ImageIO
import VersoCore
import Vision

public struct PhotoScanInsightDTO: Codable, Sendable, Equatable {
    public let filePath: String
    public let suggestedDateISO: String?
    public let suggestedDateRaw: String?
    public let suggestedStoryText: String?
    public let suggestedRotationDeg: Int
    public let sceneTags: [String]
    public let dhashHex: String?
    public let detectedColorCast: String?
    public let sharpnessScore: Double?

    public init(
        filePath: String,
        suggestedDateISO: String?,
        suggestedDateRaw: String?,
        suggestedStoryText: String?,
        suggestedRotationDeg: Int,
        sceneTags: [String],
        dhashHex: String?,
        detectedColorCast: String? = nil,
        sharpnessScore: Double? = nil
    ) {
        self.filePath = filePath
        self.suggestedDateISO = suggestedDateISO
        self.suggestedDateRaw = suggestedDateRaw
        self.suggestedStoryText = suggestedStoryText
        self.suggestedRotationDeg = suggestedRotationDeg
        self.sceneTags = sceneTags
        self.dhashHex = dhashHex
        self.detectedColorCast = detectedColorCast
        self.sharpnessScore = sharpnessScore
    }
}

public struct DuplicateScanMemberDTO: Codable, Sendable, Equatable {
    public let filePath: String
    public let filename: String
    public let relativeFolder: String
    public let fileSizeBytes: Int64
    public let pixelWidth: Int?
    public let pixelHeight: Int?
    public let modifiedAtUnixMs: Int64
    public let isRecommendedMaster: Bool
    public let sharpnessScore: Double?

    public init(
        filePath: String,
        filename: String,
        relativeFolder: String,
        fileSizeBytes: Int64,
        pixelWidth: Int?,
        pixelHeight: Int?,
        modifiedAtUnixMs: Int64,
        isRecommendedMaster: Bool,
        sharpnessScore: Double? = nil
    ) {
        self.filePath = filePath
        self.filename = filename
        self.relativeFolder = relativeFolder
        self.fileSizeBytes = fileSizeBytes
        self.pixelWidth = pixelWidth
        self.pixelHeight = pixelHeight
        self.modifiedAtUnixMs = modifiedAtUnixMs
        self.isRecommendedMaster = isRecommendedMaster
        self.sharpnessScore = sharpnessScore
    }
}

public struct SimilarPhotoMatchDTO: Codable, Sendable, Equatable {
    public let filePath: String
    public let filename: String
    public let relativeFolder: String
    public let similarityPct: Int
    public let hasDate: Bool
    public let hasPlace: Bool

    public init(
        filePath: String,
        filename: String,
        relativeFolder: String,
        similarityPct: Int,
        hasDate: Bool,
        hasPlace: Bool
    ) {
        self.filePath = filePath
        self.filename = filename
        self.relativeFolder = relativeFolder
        self.similarityPct = similarityPct
        self.hasDate = hasDate
        self.hasPlace = hasPlace
    }
}

public struct SimilarPhotosResultDTO: Codable, Sendable, Equatable {
    public let anchorFilePath: String
    public let matches: [SimilarPhotoMatchDTO]

    public init(anchorFilePath: String, matches: [SimilarPhotoMatchDTO]) {
        self.anchorFilePath = anchorFilePath
        self.matches = matches
    }
}

public struct DuplicateScanGroupDTO: Codable, Sendable, Equatable {
    public let groupID: String
    public let hammingDistance: Int
    public let members: [DuplicateScanMemberDTO]

    public init(groupID: String, hammingDistance: Int, members: [DuplicateScanMemberDTO]) {
        self.groupID = groupID
        self.hammingDistance = hammingDistance
        self.members = members
    }
}

public struct FolderScanAnalysisDTO: Codable, Sendable, Equatable {
    public let insights: [String: PhotoScanInsightDTO]
    public let duplicateGroups: [DuplicateScanGroupDTO]

    public init(
        insights: [String: PhotoScanInsightDTO],
        duplicateGroups: [DuplicateScanGroupDTO]
    ) {
        self.insights = insights
        self.duplicateGroups = duplicateGroups
    }
}

/// 100% on-device scan intelligence engine:
/// - Extracts verifiable printed quartz film date suggestions (`'95 07 30`, `30 7 '95`, `1985.08.14`) without ever auto-mutating files.
/// - Pairs back-of-photo (`_verso`, `_back`, `_dos`) OCR transcriptions as verifiable story suggestions.
/// - Classifies 1,303 visual scene concepts via Apple Vision (`VNClassifyImageRequest`) for offline natural-language search.
/// - Computes 64-bit perceptual difference hashes (`dHash`) to surface duplicate/near-duplicate scans.
public enum ScanIntelligenceEngine {
    public static func makeDateDismissKey(filePath: String) -> String {
        "ocr_date:\(filePath)"
    }

    public static func makeStoryDismissKey(filePath: String) -> String {
        "ocr_story:\(filePath)"
    }

    public static func makeRotationDismissKey(filePath: String) -> String {
        "rotation:\(filePath)"
    }

    public static func makeColorCastDismissKey(filePath: String) -> String {
        "color_cast:\(filePath)"
    }

    public static func analyzeFolder(
        items: [MediaMetadataSummary],
        indexDB: VersoIndexDB = .shared,
        indexMissing: Bool = true
    ) async -> FolderScanAnalysisDTO {
        let localPhotos = items.filter { $0.mediaKind == .photo && !$0.isCloudEvicted }
        guard !localPhotos.isEmpty else {
            return FolderScanAnalysisDTO(insights: [:], duplicateGroups: [])
        }

        let allPaths = localPhotos.map(\.filePath)
        var mediaRows = indexDB.lookupMedia(forPaths: allPaths)
        let existingFaces = indexDB.lookupFaces(forPaths: allPaths)

        let needsScanPass = indexMissing
            ? localPhotos.filter { photo in
                guard let row = mediaRows[photo.filePath] else { return true }
                if row.fileSize != photo.fileSizeBytes || row.mtimeMs != photo.modifiedAtUnixMs {
                    return true
                }
                return row.dhash == nil || row.sharpnessScore == nil || row.featurePrint.isEmpty
            }
            : []

        if !needsScanPass.isEmpty {
            let maxConcurrency = 2
            var pendingUpdates: [(media: IndexedMediaRow, faces: [IndexedFaceRow])] = []
            pendingUpdates.reserveCapacity(min(20, needsScanPass.count))

            await withTaskGroup(of: IndexedMediaRow?.self) { group in
                var iterator = needsScanPass.makeIterator()
                var active = 0

                while active < maxConcurrency, let photo = iterator.next() {
                    active += 1
                    let prevRot = mediaRows[photo.filePath]?.suggestedRotationDeg ?? 0
                    group.addTask {
                        Self.extractSinglePhotoMediaRow(photo: photo, fallbackRotationDeg: prevRot)
                    }
                }

                while let result = await group.next() {
                    active -= 1
                    if let row = result {
                        mediaRows[row.filePath] = row
                        let keepFaces = existingFaces[row.filePath] ?? []
                        pendingUpdates.append((media: row, faces: keepFaces))
                        if pendingUpdates.count >= 16 {
                            indexDB.upsertPhotoBatch(pendingUpdates)
                            pendingUpdates.removeAll(keepingCapacity: true)
                        }
                    }

                    if let nextPhoto = iterator.next() {
                        active += 1
                        let prevRot = mediaRows[nextPhoto.filePath]?.suggestedRotationDeg ?? 0
                        group.addTask {
                            Self.extractSinglePhotoMediaRow(photo: nextPhoto, fallbackRotationDeg: prevRot)
                        }
                    }
                }
            }

            if !pendingUpdates.isEmpty {
                indexDB.upsertPhotoBatch(pendingUpdates)
            }
        }

        let dismissed = indexDB.loadDismissedKeys()
        return buildAnalysis(
            localPhotos: localPhotos,
            mediaRows: mediaRows,
            dismissedKeys: dismissed
        )
    }

    /// Pure deterministic insight & duplicate builder over indexed rows (directly unit-testable).
    public static func buildAnalysis(
        localPhotos: [MediaMetadataSummary],
        mediaRows: [String: IndexedMediaRow],
        dismissedKeys: Set<String>
    ) -> FolderScanAnalysisDTO {
        // Map companion `_verso` / `_back` / `_dos` OCR texts to their front photo stem
        var versoTextByFrontStem: [String: String] = [:]
        for photo in localPhotos {
            if let frontStem = extractFrontStemFromVersoFilename(
                filename: photo.filename,
                relativeFolder: photo.relativeFolder
            ),
            let text = mediaRows[photo.filePath]?.ocrText?.trimmingCharacters(in: .whitespacesAndNewlines),
            !text.isEmpty {
                versoTextByFrontStem[frontStem] = text
            }
        }

        var insights: [String: PhotoScanInsightDTO] = [:]
        insights.reserveCapacity(localPhotos.count)

        for photo in localPhotos {
            guard let row = mediaRows[photo.filePath] else { continue }

            let dateDismissed = dismissedKeys.contains(makeDateDismissKey(filePath: photo.filePath))
            let storyDismissed = dismissedKeys.contains(makeStoryDismissKey(filePath: photo.filePath))
            let rotDismissed = dismissedKeys.contains(makeRotationDismissKey(filePath: photo.filePath))
            let castDismissed = dismissedKeys.contains(makeColorCastDismissKey(filePath: photo.filePath))

            let stemKey = canonicalPhotoStemKey(filename: photo.filename, relativeFolder: photo.relativeFolder)
            let pairedVersoText = versoTextByFrontStem[stemKey]
            let directText = row.ocrText?.trimmingCharacters(in: .whitespacesAndNewlines)
            let candidateStory: String?
            if storyDismissed {
                candidateStory = nil
            } else if let paired = pairedVersoText, !paired.isEmpty {
                candidateStory = paired
            } else if let direct = directText, direct.count >= 12 {
                candidateStory = direct
            } else {
                candidateStory = nil
            }

            let dhashHex = row.dhash.map { String(format: "%016llx", $0) }
            let effectiveCast: String? = castDismissed ? nil : row.detectedColorCast

            insights[photo.filePath] = PhotoScanInsightDTO(
                filePath: photo.filePath,
                suggestedDateISO: dateDismissed ? nil : row.ocrDateISO,
                suggestedDateRaw: dateDismissed ? nil : row.ocrDateRaw,
                suggestedStoryText: candidateStory,
                suggestedRotationDeg: rotDismissed ? 0 : row.suggestedRotationDeg,
                sceneTags: row.sceneTags,
                dhashHex: dhashHex,
                detectedColorCast: effectiveCast,
                sharpnessScore: row.sharpnessScore
            )
        }

        let duplicateGroups = findDuplicateGroups(
            localPhotos: localPhotos,
            mediaRows: mediaRows,
            maxHammingDistance: 5
        )

        return FolderScanAnalysisDTO(insights: insights, duplicateGroups: duplicateGroups)
    }

    public static func extractSinglePhotoMediaRow(
        photo: MediaMetadataSummary,
        fallbackRotationDeg: Int
    ) -> IndexedMediaRow? {
        guard let cgImage = FaceDetector.decodeUprightCGImage(inFilePath: photo.filePath, maxPixelSize: 1024) else {
            return nil
        }

        let dhash = computeDHash64(cgImage: cgImage)
        let sharpnessScore = computeSharpnessScore(cgImage: cgImage)
        let colorCast = ScanRestorationEngine.classifyColorCast(cgImage: cgImage)

        let classifyReq = VNClassifyImageRequest()
        let ocrReq = VNRecognizeTextRequest()
        ocrReq.recognitionLevel = .accurate
        ocrReq.usesLanguageCorrection = true
        ocrReq.recognitionLanguages = ["fr-FR", "en-US"]
        let featurePrintReq = VNGenerateImageFeaturePrintRequest()

        let handler = VNImageRequestHandler(cgImage: cgImage, orientation: .up, options: [:])
        try? handler.perform([classifyReq, ocrReq, featurePrintReq])

        let featurePrint: [Float]
        if let obs = featurePrintReq.results?.first as? VNFeaturePrintObservation {
            featurePrint = extractNormalizedFloats(from: obs)
        } else {
            featurePrint = []
        }

        let suggestedRotation = detectSuggestedRotationDeg(
            cgImage: cgImage,
            fallbackRotationDeg: fallbackRotationDeg
        )

        let sceneTags: [String] = (classifyReq.results ?? [])
            .filter { $0.confidence >= 0.22 }
            .prefix(14)
            .map(\.identifier)

        var allTextLines: [String] = (ocrReq.results ?? []).compactMap {
            $0.topCandidates(1).first?.string.trimmingCharacters(in: .whitespacesAndNewlines)
        }.filter { !$0.isEmpty }

        // Check if a date stamp was found in upright OCR; if not, check rotated 90/270 edge strips (for vertical film stamps like 596295-007.tif)
        var parsedStamp = parseFilmDateStamp(fromLines: allTextLines)
        if parsedStamp == nil {
            let rotatedLines = recognizeRotatedEdgeText(cgImage: cgImage)
            if !rotatedLines.isEmpty {
                parsedStamp = parseFilmDateStamp(fromLines: rotatedLines)
                allTextLines.append(contentsOf: rotatedLines)
            }
        }

        // Keep meaningful prose lines (excluding pure short numeric date stamps) for back-of-photo notes
        let narrativeLines = allTextLines.filter { line in
            let letters = line.unicodeScalars.filter { CharacterSet.letters.contains($0) }.count
            return letters >= 4
        }
        let joinedNarrative = narrativeLines.isEmpty ? nil : narrativeLines.joined(separator: " ")

        return IndexedMediaRow(
            filePath: photo.filePath,
            fileSize: photo.fileSizeBytes,
            mtimeMs: photo.modifiedAtUnixMs,
            dhash: dhash,
            suggestedRotationDeg: suggestedRotation,
            ocrDateISO: parsedStamp?.isoDate,
            ocrDateRaw: parsedStamp?.rawSnippet,
            ocrText: joinedNarrative,
            sceneTags: sceneTags,
            sharpnessScore: sharpnessScore,
            detectedColorCast: colorCast,
            featurePrint: featurePrint
        )
    }

    // MARK: - Optical Sharpness, Scene Feature Prints & Orientation Detection

    /// Computes a deterministic 0..100 sharpness score from the 2D Laplacian variance of a 256x256 luminance plane.
    public static func computeSharpnessScore(cgImage: CGImage) -> Double {
        let width = 256
        let height = 256
        var pixels = [UInt8](repeating: 0, count: width * height)
        let graySpace = CGColorSpaceCreateDeviceGray()

        let ok = pixels.withUnsafeMutableBytes { buf -> Bool in
            guard let ctx = CGContext(
                data: buf.baseAddress,
                width: width,
                height: height,
                bitsPerComponent: 8,
                bytesPerRow: width,
                space: graySpace,
                bitmapInfo: CGImageAlphaInfo.none.rawValue
            ) else {
                return false
            }
            ctx.interpolationQuality = .medium
            ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        guard ok else { return 0.0 }

        var sum: Double = 0
        var sumSq: Double = 0
        var count = 0

        for y in 1..<(height - 1) {
            let row = y * width
            let rowUp = (y - 1) * width
            let rowDown = (y + 1) * width
            for x in 1..<(width - 1) {
                let c = Double(pixels[row + x])
                let lap = 4.0 * c
                    - Double(pixels[row + x - 1])
                    - Double(pixels[row + x + 1])
                    - Double(pixels[rowUp + x])
                    - Double(pixels[rowDown + x])
                sum += lap
                sumSq += lap * lap
                count += 1
            }
        }

        guard count > 0 else { return 0.0 }
        let mean = sum / Double(count)
        let variance = max(0.0, (sumSq / Double(count)) - (mean * mean))
        let scaled = min(100.0, (log10(1.0 + variance) / 4.2) * 100.0)
        return (scaled * 10.0).rounded() / 10.0
    }

    /// Extracts an L2-normalized float scene descriptor via Apple Vision `VNGenerateImageFeaturePrintRequest`.
    public static func extractFeaturePrint(cgImage: CGImage) -> [Float] {
        let req = VNGenerateImageFeaturePrintRequest()
        let handler = VNImageRequestHandler(cgImage: cgImage, orientation: .up, options: [:])
        try? handler.perform([req])
        guard let obs = req.results?.first as? VNFeaturePrintObservation else {
            return []
        }
        return extractNormalizedFloats(from: obs)
    }

    private static func extractNormalizedFloats(from observation: VNFeaturePrintObservation) -> [Float] {
        let count = observation.elementCount
        guard count > 0 else { return [] }
        let data = observation.data

        var floats: [Float] = []
        switch observation.elementType {
        case .float:
            guard data.count >= count * MemoryLayout<Float>.size else { return [] }
            floats = data.withUnsafeBytes { rawBuf in
                let ptr = rawBuf.bindMemory(to: Float.self)
                return Array(ptr.prefix(count))
            }
        case .double:
            guard data.count >= count * MemoryLayout<Double>.size else { return [] }
            floats = data.withUnsafeBytes { rawBuf in
                let ptr = rawBuf.bindMemory(to: Double.self)
                return ptr.prefix(count).map { Float($0) }
            }
        default:
            return []
        }
        return FaceEmbeddingEngine.l2Normalize(floats)
    }

    /// Probes rotated face orientations (90 CW, 270 CW, 180 CW) only when upright detection finds no faces
    /// so sideways or upside-down scanned portraits receive an automatic verifiable rotation suggestion.
    public static func detectSuggestedRotationDeg(
        cgImage: CGImage,
        fallbackRotationDeg: Int
    ) -> Int {
        if fallbackRotationDeg == 90 || fallbackRotationDeg == 180 || fallbackRotationDeg == 270 {
            return fallbackRotationDeg
        }

        // First verify whether upright orientation already detects a face
        let uprightReq = VNDetectFaceRectanglesRequest()
        try? VNImageRequestHandler(cgImage: cgImage, orientation: .up, options: [:]).perform([uprightReq])
        if let uprightFaces = uprightReq.results, !uprightFaces.isEmpty {
            return 0
        }

        // Orientation mapping matching EXIF & MediaMetadataWriter.rotateLossless:
        // .right (EXIF 6) interprets pixels rotated 90 deg CW -> needs 90 CW fix
        // .left  (EXIF 8) interprets pixels rotated 270 deg CW -> needs 270 CW fix
        // .down  (EXIF 3) interprets pixels rotated 180 deg CW -> needs 180 CW fix
        let probes: [(orientation: CGImagePropertyOrientation, cwDegrees: Int)] = [
            (.right, 90),
            (.left, 270),
            (.down, 180),
        ]

        var bestDegrees = 0
        var bestScore: Double = 0
        for probe in probes {
            let req = VNDetectFaceRectanglesRequest()
            try? VNImageRequestHandler(cgImage: cgImage, orientation: probe.orientation, options: [:]).perform([req])
            let faces = (req.results ?? []).filter { obs in
                let minSide = min(obs.boundingBox.width, obs.boundingBox.height)
                return minSide >= 0.05 && obs.confidence >= 0.65
            }
            if !faces.isEmpty {
                let score = faces.reduce(0.0) { $0 + Double($1.confidence) }
                if score > bestScore {
                    bestScore = score
                    bestDegrees = probe.cwDegrees
                }
            }
        }
        return bestDegrees
    }

    /// Finds visually similar same-scene photos within `items` purely read-only against cached SQLite feature prints.
    public static func findVisuallySimilar(
        anchorFilePath: String,
        items: [MediaMetadataSummary],
        indexDB: VersoIndexDB = .shared,
        maxResults: Int = 24,
        minSimilarityPct: Int = 74
    ) -> SimilarPhotosResultDTO {
        let localPhotos = items.filter { $0.mediaKind == .photo && !$0.isCloudEvicted }
        guard !localPhotos.isEmpty else {
            return SimilarPhotosResultDTO(anchorFilePath: anchorFilePath, matches: [])
        }

        var allPaths = localPhotos.map(\.filePath)
        if !allPaths.contains(anchorFilePath) {
            allPaths.append(anchorFilePath)
        }
        let mediaRows = indexDB.lookupMedia(forPaths: allPaths)

        var anchorPrint = mediaRows[anchorFilePath]?.featurePrint ?? []
        if anchorPrint.isEmpty,
           let anchorCG = FaceDetector.decodeUprightCGImage(inFilePath: anchorFilePath, maxPixelSize: 512) {
            anchorPrint = extractFeaturePrint(cgImage: anchorCG)
        }
        guard !anchorPrint.isEmpty else {
            return SimilarPhotosResultDTO(anchorFilePath: anchorFilePath, matches: [])
        }

        return findVisuallySimilar(
            anchorFilePath: anchorFilePath,
            anchorFeaturePrint: anchorPrint,
            localPhotos: localPhotos,
            mediaRows: mediaRows,
            maxResults: maxResults,
            minSimilarityPct: minSimilarityPct
        )
    }

    /// Pure deterministic visual similarity matcher over preloaded feature print vectors (directly unit-testable).
    public static func findVisuallySimilar(
        anchorFilePath: String,
        anchorFeaturePrint: [Float],
        localPhotos: [MediaMetadataSummary],
        mediaRows: [String: IndexedMediaRow],
        maxResults: Int = 24,
        minSimilarityPct: Int = 74
    ) -> SimilarPhotosResultDTO {
        guard !anchorFeaturePrint.isEmpty else {
            return SimilarPhotosResultDTO(anchorFilePath: anchorFilePath, matches: [])
        }

        var scored: [SimilarPhotoMatchDTO] = []
        for photo in localPhotos where photo.filePath != anchorFilePath {
            guard let fp = mediaRows[photo.filePath]?.featurePrint,
                  fp.count == anchorFeaturePrint.count else {
                continue
            }
            let cos = FaceEmbeddingEngine.cosineSimilarity(anchorFeaturePrint, fp)
            let pct = max(0, min(100, Int((Double(cos) * 100.0).rounded())))
            guard pct >= minSimilarityPct else { continue }

            let hasDate = !(photo.captureDateRaw?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
            let hasPlace = photo.gps != nil
                || !(photo.city?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
                || !(photo.sublocation?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)

            scored.append(
                SimilarPhotoMatchDTO(
                    filePath: photo.filePath,
                    filename: photo.filename,
                    relativeFolder: photo.relativeFolder,
                    similarityPct: pct,
                    hasDate: hasDate,
                    hasPlace: hasPlace
                )
            )
        }

        scored.sort { lhs, rhs in
            if lhs.similarityPct != rhs.similarityPct {
                return lhs.similarityPct > rhs.similarityPct
            }
            return lhs.filename.localizedStandardCompare(rhs.filename) == .orderedAscending
        }

        let capped = maxResults > 0 ? Array(scored.prefix(maxResults)) : scored
        return SimilarPhotosResultDTO(anchorFilePath: anchorFilePath, matches: capped)
    }

    private static func recognizeRotatedEdgeText(cgImage: CGImage) -> [String] {
        let w = cgImage.width
        let h = cgImage.height
        guard w >= 120, h >= 120 else { return [] }

        // Right 22% and Left 22% margin strips where 35mm cameras burn vertical quartz date stamps on portrait shots
        let stripW = max(48, Int(Double(w) * 0.22))
        let strips = [
            CGRect(x: w - stripW, y: 0, width: stripW, height: h),
            CGRect(x: 0, y: 0, width: stripW, height: h),
        ]

        var collected: [String] = []
        for rect in strips {
            guard let sub = cgImage.cropping(to: rect) else { continue }
            for orientation: CGImagePropertyOrientation in [.left, .right] {
                let req = VNRecognizeTextRequest()
                req.recognitionLevel = .fast
                req.usesLanguageCorrection = false
                try? VNImageRequestHandler(cgImage: sub, orientation: orientation, options: [:]).perform([req])
                let lines = (req.results ?? []).compactMap { $0.topCandidates(1).first?.string }
                if !lines.isEmpty {
                    collected.append(contentsOf: lines)
                    if parseFilmDateStamp(fromLines: collected) != nil {
                        return collected
                    }
                }
            }
        }
        return collected
    }

    // MARK: - 35mm / APS Quartz Film Date Stamp Parser

    /// Parses classic analog camera quartz date stamps (`'95 7 30`, `30 7 '95`, `30.07.95`, `1985.08.14`)
    /// from OCR lines without confusing arbitrary numbers.
    public static func parseFilmDateStamp(fromLines lines: [String]) -> (isoDate: String, rawSnippet: String)? {
        guard !lines.isEmpty else { return nil }

        // Evaluate individual lines first, then adjacent-line pairs (e.g. ["30", "7 95"] split across 2 boxes by Vision)
        var candidates: [String] = lines
        if lines.count >= 2 {
            for i in 0..<(lines.count - 1) {
                candidates.append("\(lines[i]) \(lines[i + 1])")
            }
        }

        let patterns = [
            // 1) 'YY M D or YYYY.MM.DD (Year-first Japanese/APS quartz back: '95 7 30, 1985.08.14, 95-07-30)
            #"(?:^|[^\d])(['’]?\d{2}|19\d{2}|20[0-2]\d)[\s./\-]+(\d{1,2})[\s./\-]+(\d{1,2})(?:$|[^\d])"#,
            // 2) D M 'YY or DD.MM.YYYY (Day-first European/Canadian quartz back: 30 7 '95, 30 7 95, 14.08.1985)
            #"(?:^|[^\d])(\d{1,2})[\s./\-]+(\d{1,2})[\s./\-]+(['’]?\d{2}|19\d{2}|20[0-2]\d)(?:$|[^\d])"#,
        ]

        // Check explicit apostrophe-marked year (`'95`) or 4-digit year first so `30 7 '95` is unambiguously Day-Month-Year
        for text in candidates {
            let normalized = text.replacingOccurrences(of: "’", with: "'")

            // Case A: Day Month 'YY or DD Month YYYY (e.g. "30 7 '95" or "30 07 1995")
            if let m = firstRegexGroups(pattern: patterns[1], in: normalized),
               (m.groups[2].hasPrefix("'") || m.groups[2].count == 4 || (Int(m.groups[0]) ?? 0) > 12) {
                if let d = Int(m.groups[0]),
                   let mo = Int(m.groups[1]),
                   let yr = expandTwoOrFourDigitYear(m.groups[2]),
                   isValidCalendarDate(year: yr, month: mo, day: d) {
                    return (String(format: "%04d-%02d-%02d", yr, mo, d), m.matched.trimmingCharacters(in: .whitespacesAndNewlines))
                }
            }

            // Case B: 'YY Month Day or YYYY Month Day (e.g. "'85 8 14" or "1985.08.14")
            if let m = firstRegexGroups(pattern: patterns[0], in: normalized),
               (m.groups[0].hasPrefix("'") || m.groups[0].count == 4 || (Int(m.groups[0]) ?? 0) >= 50) {
                if let yr = expandTwoOrFourDigitYear(m.groups[0]),
                   let mo = Int(m.groups[1]),
                   let d = Int(m.groups[2]),
                   isValidCalendarDate(year: yr, month: mo, day: d) {
                    return (String(format: "%04d-%02d-%02d", yr, mo, d), m.matched.trimmingCharacters(in: .whitespacesAndNewlines))
                }
            }

            // Case C: Unmarked 2-digit year at end where year >= 50 (e.g. "12 07 95" -> 1995-07-12)
            if let m = firstRegexGroups(pattern: patterns[1], in: normalized) {
                if let d = Int(m.groups[0]),
                   let mo = Int(m.groups[1]),
                   let yr = expandTwoOrFourDigitYear(m.groups[2]),
                   (yr >= 1955 && yr <= 2029),
                   isValidCalendarDate(year: yr, month: mo, day: d) {
                    return (String(format: "%04d-%02d-%02d", yr, mo, d), m.matched.trimmingCharacters(in: .whitespacesAndNewlines))
                }
            }
        }

        return nil
    }

    private static func expandTwoOrFourDigitYear(_ token: String) -> Int? {
        let stripped = token.replacingOccurrences(of: "'", with: "")
        guard let val = Int(stripped) else { return nil }
        if stripped.count == 4 {
            return (val >= 1880 && val <= 2029) ? val : nil
        }
        if stripped.count == 2 {
            return val <= 29 ? (2000 + val) : (1900 + val)
        }
        return nil
    }

    private static func isValidCalendarDate(year: Int, month: Int, day: Int) -> Bool {
        guard year >= 1880 && year <= 2029, (1...12).contains(month), (1...31).contains(day) else {
            return false
        }
        var comps = DateComponents()
        comps.calendar = Calendar(identifier: .gregorian)
        comps.year = year
        comps.month = month
        comps.day = day
        return comps.isValidDate
    }

    private static func firstRegexGroups(pattern: String, in text: String) -> (matched: String, groups: [String])? {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return nil }
        let nsRange = NSRange(text.startIndex..<text.endIndex, in: text)
        guard let match = regex.firstMatch(in: text, range: nsRange),
              let fullRange = Range(match.range(at: 0), in: text) else {
            return nil
        }
        var groups: [String] = []
        for idx in 1..<match.numberOfRanges {
            if let r = Range(match.range(at: idx), in: text) {
                groups.append(String(text[r]))
            }
        }
        return (String(text[fullRange]), groups)
    }

    // MARK: - Back-of-Photo (`_verso` / `_back` / `_dos`) Stem Pairing

    public static func canonicalPhotoStemKey(filename: String, relativeFolder: String) -> String {
        let ext = (filename as NSString).pathExtension
        var stem = ext.isEmpty ? filename : String(filename.dropLast(ext.count + 1))
        stem = stem.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return "\(relativeFolder.lowercased())::\(stem)"
    }

    public static func extractFrontStemFromVersoFilename(filename: String, relativeFolder: String) -> String? {
        let ext = (filename as NSString).pathExtension
        let rawStem = (ext.isEmpty ? filename : String(filename.dropLast(ext.count + 1)))
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()

        let suffixes = ["_verso", "-verso", " verso", "_back", "-back", " back", "_dos", "-dos", " dos"]
        for suffix in suffixes where rawStem.hasSuffix(suffix) {
            let base = String(rawStem.dropLast(suffix.count)).trimmingCharacters(in: .whitespacesAndNewlines)
            if !base.isEmpty {
                return "\(relativeFolder.lowercased())::\(base)"
            }
        }
        return nil
    }

    // MARK: - 64-Bit Perceptual Difference Hash (`dHash`) & Duplicate Grouping

    /// Renders `cgImage` into a `9x8` grayscale buffer and computes a 64-bit horizontal gradient hash (`dHash`).
    public static func computeDHash64(cgImage: CGImage) -> UInt64? {
        let width = 9
        let height = 8
        var pixels = [UInt8](repeating: 0, count: width * height)
        let graySpace = CGColorSpaceCreateDeviceGray()

        let ok = pixels.withUnsafeMutableBytes { buf -> Bool in
            guard let ctx = CGContext(
                data: buf.baseAddress,
                width: width,
                height: height,
                bitsPerComponent: 8,
                bytesPerRow: width,
                space: graySpace,
                bitmapInfo: CGImageAlphaInfo.none.rawValue
            ) else {
                return false
            }
            ctx.interpolationQuality = .medium
            ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        guard ok else { return nil }

        var hash: UInt64 = 0
        var bitIndex: UInt64 = 0
        for row in 0..<height {
            let rowOffset = row * width
            for col in 0..<(width - 1) {
                if pixels[rowOffset + col] > pixels[rowOffset + col + 1] {
                    hash |= (1 << bitIndex)
                }
                bitIndex += 1
            }
        }
        return hash
    }

    public static func hammingDistance(_ a: UInt64, _ b: UInt64) -> Int {
        (a ^ b).nonzeroBitCount
    }

    public static func findDuplicateGroups(
        localPhotos: [MediaMetadataSummary],
        mediaRows: [String: IndexedMediaRow],
        maxHammingDistance: Int = 5
    ) -> [DuplicateScanGroupDTO] {
        let hashedPhotos: [(photo: MediaMetadataSummary, hash: UInt64)] = localPhotos.compactMap { p in
            guard let h = mediaRows[p.filePath]?.dhash else { return nil }
            return (p, h)
        }
        guard hashedPhotos.count >= 2, hashedPhotos.count <= 2500 else { return [] }

        let n = hashedPhotos.count
        var parent = Array(0..<n)
        var groupMinDist = Array(repeating: Int.max, count: n)

        func find(_ x: Int) -> Int {
            var cur = x
            while parent[cur] != cur {
                parent[cur] = parent[parent[cur]]
                cur = parent[cur]
            }
            return cur
        }

        for i in 0..<n {
            for j in (i + 1)..<n {
                let dist = hammingDistance(hashedPhotos[i].hash, hashedPhotos[j].hash)
                if dist <= maxHammingDistance {
                    let ri = find(i)
                    let rj = find(j)
                    let mergedDist = min(dist, min(groupMinDist[ri], groupMinDist[rj]))
                    if ri != rj {
                        parent[rj] = ri
                    }
                    groupMinDist[ri] = mergedDist
                }
            }
        }

        var buckets: [Int: [MediaMetadataSummary]] = [:]
        for i in 0..<n {
            buckets[find(i), default: []].append(hashedPhotos[i].photo)
        }

        var groups: [DuplicateScanGroupDTO] = []
        for (rootIdx, members) in buckets where members.count >= 2 {
            // Rank master candidate: lossless TIFF/PNG > pixel area (or optical sharpness when resolution is within 10%) > largest byte size
            let sorted = members.sorted { lhs, rhs in
                let lhsLossless = isLosslessExtension(lhs.filename) ? 1 : 0
                let rhsLossless = isLosslessExtension(rhs.filename) ? 1 : 0
                if lhsLossless != rhsLossless { return lhsLossless > rhsLossless }

                let lhsPixels = (lhs.pixelWidth ?? 0) * (lhs.pixelHeight ?? 0)
                let rhsPixels = (rhs.pixelWidth ?? 0) * (rhs.pixelHeight ?? 0)
                let maxPixels = max(lhsPixels, rhsPixels)
                let minPixels = min(lhsPixels, rhsPixels)
                let similarResolution = maxPixels == 0 || Double(minPixels) / Double(maxPixels) >= 0.90

                let lhsSharp = mediaRows[lhs.filePath]?.sharpnessScore ?? 0.0
                let rhsSharp = mediaRows[rhs.filePath]?.sharpnessScore ?? 0.0
                if similarResolution && abs(lhsSharp - rhsSharp) >= 2.0 {
                    return lhsSharp > rhsSharp
                }

                if lhsPixels != rhsPixels { return lhsPixels > rhsPixels }
                if abs(lhsSharp - rhsSharp) >= 0.5 { return lhsSharp > rhsSharp }

                return lhs.fileSizeBytes > rhs.fileSizeBytes
            }

            let dtos: [DuplicateScanMemberDTO] = sorted.enumerated().map { idx, m in
                DuplicateScanMemberDTO(
                    filePath: m.filePath,
                    filename: m.filename,
                    relativeFolder: m.relativeFolder,
                    fileSizeBytes: m.fileSizeBytes,
                    pixelWidth: m.pixelWidth,
                    pixelHeight: m.pixelHeight,
                    modifiedAtUnixMs: m.modifiedAtUnixMs,
                    isRecommendedMaster: idx == 0,
                    sharpnessScore: mediaRows[m.filePath]?.sharpnessScore
                )
            }
            let minD = groupMinDist[rootIdx] == Int.max ? 0 : groupMinDist[rootIdx]
            groups.append(
                DuplicateScanGroupDTO(
                    groupID: "dup-\(dtos[0].filePath)",
                    hammingDistance: minD,
                    members: dtos
                )
            )
        }

        return groups.sorted { lhs, rhs in
            if lhs.hammingDistance != rhs.hammingDistance {
                return lhs.hammingDistance < rhs.hammingDistance
            }
            return lhs.members.count > rhs.members.count
        }
    }

    private static func isLosslessExtension(_ filename: String) -> Bool {
        let ext = (filename as NSString).pathExtension.lowercased()
        return ext == "tif" || ext == "tiff" || ext == "png"
    }
}
