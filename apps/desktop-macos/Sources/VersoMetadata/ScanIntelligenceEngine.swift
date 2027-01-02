import CoreGraphics
import Foundation
import ImageIO
import Vision

/// Looks at one photo with Apple Vision, only on this Mac: what it shows, the text and the date
/// printed on it, its sharpness, its colors and its orientation. Never changes a file.
public enum ScanIntelligenceEngine {
    /// `faceRotationDeg` is the rotation suggested by the faces, 0 when there is none. Faces that were found
    /// already tell how the photo is turned: nobody is looked for a second time.
    static func scan(_ cgImage: CGImage, hasFaces: Bool = false, faceRotationDeg: Int) -> PhotoScan {
        let dhash = computeDHash64(cgImage: cgImage)
        let sharpnessScore = computeSharpnessScore(cgImage: cgImage)
        let colorCast = ScanRestorationEngine.classifyColorCast(cgImage: cgImage)

        let classifyReq = VNClassifyImageRequest()
        let featurePrintReq = VNGenerateImageFeaturePrintRequest()

        let handler = VNImageRequestHandler(cgImage: cgImage, orientation: .up, options: [:])
        try? handler.perform([classifyReq, featurePrintReq])

        let featurePrint: [Float]
        if let obs = featurePrintReq.results?.first as? VNFeaturePrintObservation {
            featurePrint = extractNormalizedFloats(from: obs)
        } else {
            featurePrint = []
        }

        let suggestedRotation = hasFaces
            ? faceRotationDeg
            : detectSuggestedRotationDeg(cgImage: cgImage, fallbackRotationDeg: faceRotationDeg)

        let sceneTags: [String] = (classifyReq.results ?? [])
            .filter { $0.confidence >= 0.22 }
            .prefix(14)
            .map(\.identifier)

        let text = PhotoText.of(textLines(cgImage))

        return PhotoScan(
            dhash: dhash,
            rotationDeg: suggestedRotation,
            ocrDateIso: text.dateIso,
            ocrDateRaw: text.dateRaw,
            ocrText: text.story,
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
        textLock.withLock {
            do {
                try handler.perform([request])
            } catch where request.recognitionLevel == .accurate {
                // The accurate reader does not run on every Mac, a virtual one for example.
                request.recognitionLevel = .fast
                try? handler.perform([request])
            } catch {}
        }
    }

    /// The lines of text of a photo. The edges are read again on their side only when no date was
    /// found: many cameras print it along the edge.
    static func textLines(_ cgImage: CGImage) -> [String] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        request.recognitionLanguages = ["fr-FR", "en-US"]
        read(request, with: VNImageRequestHandler(cgImage: cgImage, orientation: .up, options: [:]))
        let lines = (request.results ?? []).compactMap {
            $0.topCandidates(1).first?.string.trimmingCharacters(in: .whitespacesAndNewlines)
        }.filter { !$0.isEmpty }
        guard PhotoText.of(lines).dateRaw == nil else { return lines }
        // A date never starts on an upright line and ends on the edge.
        let edges = recognizeRotatedEdgeText(cgImage: cgImage)
        return PhotoText.of(edges).dateRaw == nil ? lines + edges : edges + lines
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
                    if PhotoText.of(collected).dateRaw != nil {
                        return collected
                    }
                }
            }
        }
        return collected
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
