import Accelerate
import CoreGraphics
import CoreML
import Foundation
import ImageIO
import Vision

/// 100% on-device biometric face alignment and embedding engine.
/// Uses bundled Apple Neural Engine ArcFace-R100 INT8 (`FaceEmbedding.mlmodelc`, 512-D) when present,
/// falling back cleanly to 5-point-aligned Vision feature prints (`VNGenerateImageFeaturePrintRequest`) in slim CI builds.
public final class FaceEmbeddingEngine: @unchecked Sendable {
    public static let shared = FaceEmbeddingEngine()

    public static let arcFaceModelID = "arcface-r100-ane"
    public static let visionFallbackModelID = "vision-featureprint-v2"

    public let activeModelID: String
    public let isBiometricCoreMLLoaded: Bool

    private let coreMLModel: MLModel?
    private let predictionLock = NSLock()

    public init(customModelURL: URL? = nil) {
        let resolvedURL = customModelURL ?? Self.locateBundledArcFaceModel()
        if let url = resolvedURL,
           let loaded = Self.loadCoreMLModel(at: url) {
            self.coreMLModel = loaded
            self.activeModelID = Self.arcFaceModelID
            self.isBiometricCoreMLLoaded = true
        } else {
            self.coreMLModel = nil
            self.activeModelID = Self.visionFallbackModelID
            self.isBiometricCoreMLLoaded = false
        }
    }

    public static func locateBundledArcFaceModel() -> URL? {
        let fm = FileManager.default
        var candidates: [URL] = []

        if let res = Bundle.main.resourceURL {
            candidates.append(res.appendingPathComponent("models/FaceEmbedding.mlmodelc", isDirectory: true))
        }
        if let appSupport = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
            candidates.append(
                appSupport
                    .appendingPathComponent("Verso/models/FaceEmbedding.mlmodelc", isDirectory: true)
            )
        }
        let cwd = URL(fileURLWithPath: fm.currentDirectoryPath, isDirectory: true)
        candidates.append(cwd.appendingPathComponent(".cache/models/FaceEmbedding.mlmodelc", isDirectory: true))

        return candidates.first { url in
            fm.fileExists(atPath: url.appendingPathComponent("coremldata.bin").path)
        }
    }

    private static func loadCoreMLModel(at url: URL) -> MLModel? {
        let cfg = MLModelConfiguration()
        cfg.computeUnits = .all
        return try? MLModel(contentsOf: url, configuration: cfg)
    }

    /// Computes cosine similarity (`-1.0 ... 1.0`) between two L2-normalized vectors of identical dimension.
    public static func cosineSimilarity(_ a: [Float], _ b: [Float]) -> Float {
        guard a.count == b.count, !a.isEmpty else { return -1.0 }
        var dot: Float = 0
        vDSP_dotpr(a, 1, b, 1, &dot, vDSP_Length(a.count))
        return dot
    }

    /// L2-normalizes a vector in-place using Accelerate SIMD (`vDSP`).
    public static func l2Normalize(_ vector: [Float]) -> [Float] {
        guard !vector.isEmpty else { return [] }
        var out = vector
        var sumSq: Float = 0
        vDSP_svesq(out, 1, &sumSq, vDSP_Length(out.count))
        let norm = sqrt(sumSq)
        guard norm > 1e-8 else { return [] }
        var inv = 1.0 / norm
        vDSP_vsmul(out, 1, &inv, &out, 1, vDSP_Length(out.count))
        return out
    }

    /// Computes the L2-normalized centroid of multiple unit vectors.
    public static func computeCentroid(_ vectors: [[Float]]) -> [Float] {
        guard let first = vectors.first, !first.isEmpty else { return [] }
        let dim = first.count
        var acc = [Float](repeating: 0, count: dim)
        var count = 0
        for v in vectors where v.count == dim {
            vDSP_vadd(acc, 1, v, 1, &acc, 1, vDSP_Length(dim))
            count += 1
        }
        guard count > 0 else { return [] }
        return l2Normalize(acc)
    }

    /// Decodes `filePath` once at `1280px`, runs face + 5-point landmark detection, aligns each face to `112x112`,
    /// and extracts its L2-normalized biometric embedding vector.
    public func extractFaces(inFilePath filePath: String) -> (faces: [IndexedFaceRow], suggestedRotationDeg: Int) {
        guard let cgImage = FaceDetector.decodeUprightCGImage(inFilePath: filePath, maxPixelSize: 1280) else {
            return ([], 0)
        }
        return extractFaces(inCGImage: cgImage, filePath: filePath)
    }

    public func extractFaces(inCGImage cgImage: CGImage, filePath: String) -> (faces: [IndexedFaceRow], suggestedRotationDeg: Int) {
        let request = VNDetectFaceLandmarksRequest()
        let handler = VNImageRequestHandler(cgImage: cgImage, orientation: .up, options: [:])
        do {
            try handler.perform([request])
        } catch {
            return ([], 0)
        }

        guard let observations = request.results, !observations.isEmpty else {
            return ([], 0)
        }

        let imgW = CGFloat(cgImage.width)
        let imgH = CGFloat(cgImage.height)

        // Sort left-to-right for deterministic faceKey ordering across runs.
        let sortedObs = observations.sorted { $0.boundingBox.midX < $1.boundingBox.midX }
        var rows: [IndexedFaceRow] = []
        var rollVotes: [Int: Int] = [:]

        for (idx, obs) in sortedObs.enumerated() {
            let box = obs.boundingBox
            let pixelW = box.width * imgW
            let pixelH = box.height * imgH
            // Skip tiny background artifacts (< 26px) that cannot carry reliable identity features.
            if min(pixelW, pixelH) < 26 {
                continue
            }

            let cx = min(max(Double(box.midX), 0.0), 1.0)
            let cy = min(max(1.0 - Double(box.midY), 0.0), 1.0)
            let rw = min(max(Double(box.width), 0.02), 1.0)
            let rh = min(max(Double(box.height), 0.02), 1.0)

            let rollRad = obs.roll?.doubleValue ?? 0.0
            let rollDeg = rollRad * 180.0 / .pi
            let snappedRot = Self.snapSuggestedRotationDegrees(fromFaceRollDegrees: rollDeg)
            if snappedRot != 0 {
                rollVotes[snappedRot, default: 0] += 1
            }

            guard let aligned112 = Self.alignFace112(cgImage: cgImage, observation: obs),
                  let vec = computeEmbedding(forAligned112Face: aligned112),
                  !vec.isEmpty else {
                continue
            }

            let qx = Int((cx * 1000.0).rounded())
            let qy = Int((cy * 1000.0).rounded())
            let faceKey = "\(filePath)#\(idx)_\(qx)_\(qy)"

            rows.append(
                IndexedFaceRow(
                    faceKey: faceKey,
                    filePath: filePath,
                    x: cx,
                    y: cy,
                    width: rw,
                    height: rh,
                    rollDeg: rollDeg,
                    embeddingModel: activeModelID,
                    embedding: vec
                )
            )
        }

        let dominantRot: Int
        if let best = rollVotes.max(by: { $0.value < $1.value }),
           best.value * 2 > sortedObs.count {
            dominantRot = best.key
        } else {
            dominantRot = 0
        }

        return (rows, dominantRot)
    }

    private static func snapSuggestedRotationDegrees(fromFaceRollDegrees rollDeg: Double) -> Int {
        // Vision face roll is counter-clockwise radians -> degrees in [-180, 180].
        if abs(rollDeg - 90.0) <= 22.0 {
            return 90
        }
        if abs(rollDeg + 90.0) <= 22.0 {
            return 270
        }
        if abs(abs(rollDeg) - 180.0) <= 22.0 {
            return 180
        }
        return 0
    }

    /// Warps the detected face onto the canonical `112x112` ArcFace coordinate frame using eye landmarks.
    public static func alignFace112(cgImage: CGImage, observation: VNFaceObservation) -> CGImage? {
        let w = CGFloat(cgImage.width)
        let h = CGFloat(cgImage.height)
        let box = observation.boundingBox

        if let lm = observation.landmarks,
           let le = lm.leftEye?.normalizedPoints, !le.isEmpty,
           let re = lm.rightEye?.normalizedPoints, !re.isEmpty {
            let centroidInTopLeftPixels = { (pts: [CGPoint]) -> CGPoint in
                let sx = pts.reduce(0.0) { $0 + $1.x } / CGFloat(pts.count)
                let sy = pts.reduce(0.0) { $0 + $1.y } / CGFloat(pts.count)
                let px = (box.origin.x + sx * box.width) * w
                let py = (1.0 - (box.origin.y + sy * box.height)) * h
                return CGPoint(x: px, y: py)
            }
            let pL = centroidInTopLeftPixels(le)
            let pR = centroidInTopLeftPixels(re)
            let dx = pR.x - pL.x
            let dy = pR.y - pL.y
            let eyeDist = hypot(dx, dy)

            if eyeDist > 5.0 {
                // Canonical ArcFace 112x112 inter-ocular span (73.5318 - 38.2946 = 35.2372 px at y = 51.6)
                let targetEyeDist: CGFloat = 35.2372
                let scale = targetEyeDist / eyeDist
                let angle = atan2(dy, dx)
                let eyeMid = CGPoint(x: (pL.x + pR.x) * 0.5, y: (pL.y + pR.y) * 0.5)
                let targetMid = CGPoint(x: 55.9132, y: 51.6)

                if let ctx = CGContext(
                    data: nil,
                    width: 112,
                    height: 112,
                    bitsPerComponent: 8,
                    bytesPerRow: 112 * 4,
                    space: CGColorSpaceCreateDeviceRGB(),
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
                ) {
                    ctx.interpolationQuality = .high
                    ctx.translateBy(x: 0, y: 112)
                    ctx.scaleBy(x: 1, y: -1)
                    ctx.translateBy(x: targetMid.x, y: targetMid.y)
                    ctx.rotate(by: -angle)
                    ctx.scaleBy(x: scale, y: scale)
                    ctx.translateBy(x: -eyeMid.x, y: -eyeMid.y)

                    ctx.saveGState()
                    ctx.translateBy(x: 0, y: h)
                    ctx.scaleBy(x: 1, y: -1)
                    ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: w, height: h))
                    ctx.restoreGState()
                    if let aligned = ctx.makeImage() {
                        return aligned
                    }
                }
            }
        }

        // Fallback padded square crop scaled to 112x112
        let cx = box.midX * w
        let cy = (1.0 - box.midY) * h
        let side = max(box.width * w, box.height * h) * 1.25
        let cropX = max(0.0, min(w - 8.0, cx - side * 0.5))
        let cropY = max(0.0, min(h - 8.0, cy - side * 0.5))
        let cropRect = CGRect(
            x: cropX,
            y: cropY,
            width: min(side, w - cropX),
            height: min(side, h - cropY)
        ).integral

        guard cropRect.width >= 8, cropRect.height >= 8,
              let sub = cgImage.cropping(to: cropRect),
              let ctx = CGContext(
                data: nil,
                width: 112,
                height: 112,
                bitsPerComponent: 8,
                bytesPerRow: 112 * 4,
                space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
              ) else {
            return nil
        }
        ctx.interpolationQuality = .high
        ctx.draw(sub, in: CGRect(x: 0, y: 0, width: 112, height: 112))
        return ctx.makeImage()
    }

    public func computeEmbedding(forAligned112Face cgImage: CGImage) -> [Float]? {
        if let model = coreMLModel {
            guard let fv = try? MLFeatureValue(
                cgImage: cgImage,
                pixelsWide: 112,
                pixelsHigh: 112,
                pixelFormatType: kCVPixelFormatType_32BGRA,
                options: nil
            ),
            let provider = try? MLDictionaryFeatureProvider(dictionary: ["faceImage": fv]) else {
                return nil
            }

            predictionLock.lock()
            let output = try? model.prediction(from: provider)
            predictionLock.unlock()

            guard let arr = output?.featureValue(for: "embedding")?.multiArrayValue else {
                return nil
            }
            let count = arr.count
            guard count > 0 else { return nil }
            var vec = [Float](repeating: 0, count: count)
            if arr.dataType == .float16 {
                let ptr = arr.dataPointer.bindMemory(to: Float16.self, capacity: count)
                for i in 0..<count { vec[i] = Float(ptr[i]) }
            } else if arr.dataType == .float32 {
                let ptr = arr.dataPointer.bindMemory(to: Float.self, capacity: count)
                for i in 0..<count { vec[i] = ptr[i] }
            } else {
                for i in 0..<count { vec[i] = arr[i].floatValue }
            }
            return Self.l2Normalize(vec)
        }

        // Fallback: Vision feature print extracted as L2-normalized Float32 vector
        let req = VNGenerateImageFeaturePrintRequest()
        let handler = VNImageRequestHandler(cgImage: cgImage, orientation: .up, options: [:])
        try? handler.perform([req])
        guard let obs = req.results?.first as? VNFeaturePrintObservation,
              obs.elementCount > 0 else {
            return nil
        }

        let data = obs.data
        if obs.elementType == .float && data.count == obs.elementCount * MemoryLayout<Float>.size {
            let raw: [Float] = data.withUnsafeBytes { buf in
                let ptr = buf.bindMemory(to: Float.self)
                return Array(ptr)
            }
            return Self.l2Normalize(raw)
        }
        return nil
    }
}
