import CoreGraphics
import Foundation
import ImageIO
import Vision

/// Looks at one photo with Apple Vision, only on this Mac: what it shows, the text and the date
/// printed on it, its sharpness, its colors and its orientation. Never changes a file.
public enum ScanIntelligenceEngine {
    /// `faceRotationDeg` is the rotation suggested by the faces, 0 when there is none.
    static func scan(_ cgImage: CGImage, faceRotationDeg: Int) -> PhotoScan {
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
        try? handler.perform([classifyReq, featurePrintReq])
        read(ocrReq, with: handler)

        let featurePrint: [Float]
        if let obs = featurePrintReq.results?.first as? VNFeaturePrintObservation {
            featurePrint = extractNormalizedFloats(from: obs)
        } else {
            featurePrint = []
        }

        let suggestedRotation = detectSuggestedRotationDeg(
            cgImage: cgImage,
            fallbackRotationDeg: faceRotationDeg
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

        return PhotoScan(
            dhash: dhash,
            rotationDeg: suggestedRotation,
            ocrDateIso: parsedStamp?.isoDate,
            ocrDateRaw: parsedStamp?.rawSnippet,
            ocrText: joinedNarrative,
            sceneTags: sceneTags,
            sharpness: sharpnessScore,
            colorCast: colorCast,
            featurePrint: Data(vector: featurePrint)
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

        // Orientation mapping matching the rotation applied by the shared core:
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

    private static let textLock = NSLock()

    /// Several text recognitions at once can wait for each other forever inside Vision, so only one
    /// runs at a time: https://developer.apple.com/forums/thread/784672
    private static func read(_ request: VNRecognizeTextRequest, with handler: VNImageRequestHandler) {
        textLock.withLock { try? handler.perform([request]) }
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
                read(req, with: VNImageRequestHandler(cgImage: sub, orientation: orientation, options: [:]))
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
            #"(?:^|[^\d])(['’]?\d{2}|19\d{2}|20\d{2})[\s./\-]+(\d{1,2})[\s./\-]+(\d{1,2})(?:$|[^\d])"#,
            // 2) D M 'YY or DD.MM.YYYY (Day-first European/Canadian quartz back: 30 7 '95, 30 7 95, 14.08.1985)
            //    An apostrophe marks a year, so a number after one is never the day.
            #"(?:^|[^\d'])(\d{1,2})[\s./\-]+(\d{1,2})[\s./\-]+(['’]?\d{2}|19\d{2}|20\d{2})(?:$|[^\d])"#,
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
                   yr >= 1955,
                   isValidCalendarDate(year: yr, month: mo, day: d) {
                    return (String(format: "%04d-%02d-%02d", yr, mo, d), m.matched.trimmingCharacters(in: .whitespacesAndNewlines))
                }
            }
        }

        return nil
    }

    /// The years that a printed date can have. A later one was misread.
    private static var possibleYears: ClosedRange<Int> {
        1880...Calendar(identifier: .gregorian).component(.year, from: Date())
    }

    private static func expandTwoOrFourDigitYear(_ token: String) -> Int? {
        let stripped = token.replacingOccurrences(of: "'", with: "")
        guard let val = Int(stripped) else { return nil }
        if stripped.count == 4 {
            return possibleYears.contains(val) ? val : nil
        }
        if stripped.count == 2 {
            // '29 is not 1929: it stays a year to come, which is refused.
            return val <= max(29, possibleYears.upperBound - 2000) ? (2000 + val) : (1900 + val)
        }
        return nil
    }

    private static func isValidCalendarDate(year: Int, month: Int, day: Int) -> Bool {
        guard possibleYears.contains(year), (1...12).contains(month), (1...31).contains(day) else {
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

    // MARK: - 64-Bit Perceptual Difference Hash (`dHash`)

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
}
