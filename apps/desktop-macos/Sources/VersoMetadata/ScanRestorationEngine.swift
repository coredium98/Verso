import CoreGraphics
import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

public struct SplitFlatbedScanResultDTO: Codable, Sendable, Equatable {
    public let detectedCount: Int
    public let createdFiles: [String]
    public let masterPreserved: Bool
    public let message: String?

    public init(
        detectedCount: Int,
        createdFiles: [String],
        masterPreserved: Bool,
        message: String? = nil
    ) {
        self.detectedCount = detectedCount
        self.createdFiles = createdFiles
        self.masterPreserved = masterPreserved
        self.message = message
    }
}

public struct PhotoRestorationPreviewDTO: Codable, Sendable, Equatable {
    public let filePath: String
    public let beforeDataUrl: String
    public let afterDataUrl: String
    public let detectedCast: String

    public init(
        filePath: String,
        beforeDataUrl: String,
        afterDataUrl: String,
        detectedCast: String
    ) {
        self.filePath = filePath
        self.beforeDataUrl = beforeDataUrl
        self.afterDataUrl = afterDataUrl
        self.detectedCast = detectedCast
    }
}

public struct SaveRestoredCopyResultDTO: Codable, Sendable, Equatable {
    public let outputPath: String
    public let masterPreserved: Bool
    public let updatedItem: MediaMetadataSummary?

    public init(
        outputPath: String,
        masterPreserved: Bool,
        updatedItem: MediaMetadataSummary? = nil
    ) {
        self.outputPath = outputPath
        self.masterPreserved = masterPreserved
        self.updatedItem = updatedItem
    }
}

/// 100% on-device paper scan toolkit:
/// 1) Detects & straightens (auto-deskew) multiple paper prints scanned together on a flatbed scanner.
/// 2) Neutralizes 1970s/1980s faded yellow/magenta color casts non-destructively while keeping master files untouched.
public enum ScanRestorationEngine {
    public enum RestorationError: LocalizedError {
        case unreadableImage(String)
        case destinationCreationFailed(String)
        case writeFailed(String)

        public var errorDescription: String? {
            switch self {
            case .unreadableImage(let path):
                return "Unable to decode scan image: \(path)"
            case .destinationCreationFailed(let path):
                return "Unable to create output file: \(path)"
            case .writeFailed(let path):
                return "Unable to write output JPEG: \(path)"
            }
        }
    }

    /// Splits a flatbed scanner sheet containing 1..8 paper photos into straightened individual JPEG copies,
    /// preserving all existing EXIF/IPTC/XMP metadata and leaving the master scan byte-for-byte untouched.
    public static func splitFlatbedScan(filePath: String) throws -> SplitFlatbedScanResultDTO {
        let sourceURL = URL(fileURLWithPath: filePath)
        guard let source = CGImageSourceCreateWithURL(sourceURL as CFURL, nil),
              let fullCG = decodeUprightFullCGImage(source: source) else {
            throw RestorationError.unreadableImage(filePath)
        }
        let existingMetadata = CGImageSourceCopyMetadataAtIndex(source, 0, nil)
        let imgW = CGFloat(fullCG.width)
        let imgH = CGFloat(fullCG.height)
        let ciImage = CIImage(cgImage: fullCG)
        let ciContext = CIContext(options: [.useSoftwareRenderer: false])

        // 1. Primary detector: Apple Vision multi-rectangle quadrilateral detection (supports tilted prints + auto-deskew)
        let rectReq = VNDetectRectanglesRequest()
        rectReq.maximumObservations = 8
        rectReq.minimumAspectRatio = 0.25
        rectReq.maximumAspectRatio = 1.0
        rectReq.minimumSize = 0.14
        rectReq.quadratureTolerance = 25.0
        rectReq.minimumConfidence = 0.55

        let handler = VNImageRequestHandler(cgImage: fullCG, orientation: .up, options: [:])
        try? handler.perform([rectReq])

        var quads: [VNRectangleObservation] = []
        let rawObs = (rectReq.results ?? []).filter { obs in
            let area = obs.boundingBox.width * obs.boundingBox.height
            return area >= 0.04 && area <= 0.94
        }
        for obs in rawObs.sorted(by: {
            ($0.boundingBox.width * $0.boundingBox.height) > ($1.boundingBox.width * $1.boundingBox.height)
        }) {
            let obsArea = max(0.0001, obs.boundingBox.width * obs.boundingBox.height)
            let overlapsOrContained = quads.contains { existing in
                let inter = existing.boundingBox.intersection(obs.boundingBox)
                let interArea = (inter.isNull || inter.isEmpty) ? 0 : (inter.width * inter.height)
                return rectIoU(existing.boundingBox, obs.boundingBox) > 0.35 || (interArea / obsArea) > 0.65
            }
            if !overlapsOrContained {
                quads.append(obs)
            }
        }

        // Sort top-to-bottom (Vision Y=1 is top), then left-to-right
        quads.sort { lhs, rhs in
            if abs(lhs.boundingBox.midY - rhs.boundingBox.midY) > 0.12 {
                return lhs.boundingBox.midY > rhs.boundingBox.midY
            }
            return lhs.boundingBox.minX < rhs.boundingBox.minX
        }

        var croppedImages: [CGImage] = []
        if !quads.isEmpty {
            for quad in quads {
                let topLeft = CIVector(x: quad.topLeft.x * imgW, y: quad.topLeft.y * imgH)
                let topRight = CIVector(x: quad.topRight.x * imgW, y: quad.topRight.y * imgH)
                let bottomLeft = CIVector(x: quad.bottomLeft.x * imgW, y: quad.bottomLeft.y * imgH)
                let bottomRight = CIVector(x: quad.bottomRight.x * imgW, y: quad.bottomRight.y * imgH)

                if let filter = CIFilter(name: "CIPerspectiveCorrection") {
                    filter.setValue(ciImage, forKey: kCIInputImageKey)
                    filter.setValue(topLeft, forKey: "inputTopLeft")
                    filter.setValue(topRight, forKey: "inputTopRight")
                    filter.setValue(bottomLeft, forKey: "inputBottomLeft")
                    filter.setValue(bottomRight, forKey: "inputBottomRight")
                    if let outCI = filter.outputImage,
                       let rendered = ciContext.createCGImage(outCI, from: outCI.extent),
                       rendered.width >= 32,
                       rendered.height >= 32 {
                        croppedImages.append(rendered)
                    }
                }
            }
        }

        // 2. Fallback detector: bright flatbed-bed connected-component bounding boxes when Vision finds < 2 prints
        if croppedImages.count < 2 {
            let fallbackBoxes = detectBedForegroundBoxes(cgImage: fullCG)
            if fallbackBoxes.count >= 2 || (croppedImages.isEmpty && fallbackBoxes.count == 1) {
                croppedImages.removeAll()
                for box in fallbackBoxes {
                    if let cropped = fullCG.cropping(to: box),
                       cropped.width >= 32,
                       cropped.height >= 32 {
                        croppedImages.append(cropped)
                    }
                }
            }
        }

        guard !croppedImages.isEmpty else {
            return SplitFlatbedScanResultDTO(
                detectedCount: 0,
                createdFiles: [],
                masterPreserved: true,
                message: "No distinct paper photo borders detected on this scan."
            )
        }

        let dirURL = sourceURL.deletingLastPathComponent()
        let stem = sourceURL.deletingPathExtension().lastPathComponent
        var created: [String] = []

        for (index, croppedCG) in croppedImages.enumerated() {
            let outURL = uniqueSiblingURL(
                directory: dirURL,
                baseName: "\(stem)_crop_\(index + 1)",
                ext: "jpg"
            )
            try writeJPEGPreservingMetadata(
                cgImage: croppedCG,
                metadata: existingMetadata,
                destinationURL: outURL,
                quality: 0.94
            )
            created.append(outURL.path)
        }

        return SplitFlatbedScanResultDTO(
            detectedCount: created.count,
            createdFiles: created,
            masterPreserved: true,
            message: nil
        )
    }

    /// Generates side-by-side Before/After JPEG previews for vintage color-cast restoration (zero file mutations).
    public static func previewRestoration(
        filePath: String,
        strength: Double = 0.75
    ) throws -> PhotoRestorationPreviewDTO {
        let clamped = max(0.0, min(1.0, strength))
        guard let previewCG = FaceDetector.decodeUprightCGImage(inFilePath: filePath, maxPixelSize: 1024) else {
            throw RestorationError.unreadableImage(filePath)
        }

        let (restoredCG, castLabel) = restoreColorChannels(cgImage: previewCG, strength: clamped)
        guard let beforeData = encodeJPEGData(cgImage: previewCG, quality: 0.85),
              let afterData = encodeJPEGData(cgImage: restoredCG, quality: 0.88) else {
            throw RestorationError.writeFailed(filePath)
        }

        return PhotoRestorationPreviewDTO(
            filePath: filePath,
            beforeDataUrl: "data:image/jpeg;base64,\(beforeData.base64EncodedString())",
            afterDataUrl: "data:image/jpeg;base64,\(afterData.base64EncodedString())",
            detectedCast: castLabel
        )
    }

    /// Saves a full-resolution restored copy (`<stem>_restored.jpg`) preserving 100% EXIF/IPTC/XMP metadata
    /// while leaving the original master `.tif`/`.jpg` completely untouched byte-for-byte.
    public static func saveRestoredCopy(
        filePath: String,
        strength: Double = 0.75,
        core: SharedCore
    ) throws -> SaveRestoredCopyResultDTO {
        let clamped = max(0.0, min(1.0, strength))
        let sourceURL = URL(fileURLWithPath: filePath)
        guard let source = CGImageSourceCreateWithURL(sourceURL as CFURL, nil),
              let fullCG = decodeUprightFullCGImage(source: source) else {
            throw RestorationError.unreadableImage(filePath)
        }
        let existingMetadata = CGImageSourceCopyMetadataAtIndex(source, 0, nil)
        let (restoredCG, _) = restoreColorChannels(cgImage: fullCG, strength: clamped)

        let dirURL = sourceURL.deletingLastPathComponent()
        let stem = sourceURL.deletingPathExtension().lastPathComponent
        let outURL = uniqueSiblingURL(directory: dirURL, baseName: "\(stem)_restored", ext: "jpg")

        try writeJPEGPreservingMetadata(
            cgImage: restoredCG,
            metadata: existingMetadata,
            destinationURL: outURL,
            quality: 0.94
        )

        try core.carrySidecar(from: sourceURL, to: outURL)
        let inspected = MediaMetadataInspector.inspect(filePath: outURL.path, allowCloudDownload: true)
        return SaveRestoredCopyResultDTO(
            outputPath: outURL.path,
            masterPreserved: true,
            updatedItem: inspected
        )
    }

    /// Fast zero-mutation vintage color cast classifier (`"warm_yellow"`, `"magenta"`, `"faded"`, or `"neutral"`).
    public static func classifyColorCast(cgImage: CGImage) -> String {
        restoreColorChannels(cgImage: cgImage, strength: 0.0).detectedCast
    }

    /// Deterministic percentile per-channel white balance + faded contrast restoration (pure RGBA buffer, GPU-independent).
    public static func restoreColorChannels(
        cgImage: CGImage,
        strength: Double
    ) -> (image: CGImage, detectedCast: String) {
        let width = cgImage.width
        let height = cgImage.height
        guard width > 0, height > 0 else { return (cgImage, "neutral") }

        let bytesPerRow = width * 4
        var pixels = [UInt8](repeating: 0, count: bytesPerRow * height)
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: &pixels,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: bytesPerRow,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue
        ) else {
            return (cgImage, "neutral")
        }
        ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))

        var histR = [Int](repeating: 0, count: 256)
        var histG = [Int](repeating: 0, count: 256)
        var histB = [Int](repeating: 0, count: 256)
        var sumR: Double = 0
        var sumG: Double = 0
        var sumB: Double = 0

        let totalPixels = width * height
        let strideStep = max(1, totalPixels / 200_000)
        var sampledCount = 0

        var pIdx = 0
        while pIdx < totalPixels {
            let off = pIdx * 4
            let r = Int(pixels[off])
            let g = Int(pixels[off + 1])
            let b = Int(pixels[off + 2])
            histR[r] += 1
            histG[g] += 1
            histB[b] += 1
            sumR += Double(r)
            sumG += Double(g)
            sumB += Double(b)
            sampledCount += 1
            pIdx += strideStep
        }

        let meanR = sumR / Double(max(1, sampledCount))
        let meanG = sumG / Double(max(1, sampledCount))
        let meanB = sumB / Double(max(1, sampledCount))

        let (loR, hiR) = percentileBounds(hist: histR, total: sampledCount)
        let (loG, hiG) = percentileBounds(hist: histG, total: sampledCount)
        let (loB, hiB) = percentileBounds(hist: histB, total: sampledCount)

        let avgSpan = ((hiR - loR) + (hiG - loG) + (hiB - loB)) / 3.0
        let detectedCast: String
        if (meanR - meanB) > 18.0 && (meanG - meanB) > 10.0 {
            detectedCast = "warm_yellow"
        } else if (meanR - meanG) > 16.0 && (meanB - meanG) > 8.0 {
            detectedCast = "magenta"
        } else if avgSpan < 175.0 {
            detectedCast = "faded"
        } else {
            detectedCast = "neutral"
        }

        if strength <= 0.001 {
            return (cgImage, detectedCast)
        }

        let lutR = buildChannelLUT(lo: loR, hi: hiR, strength: strength)
        let lutG = buildChannelLUT(lo: loG, hi: hiG, strength: strength)
        let lutB = buildChannelLUT(lo: loB, hi: hiB, strength: strength)

        for i in 0..<totalPixels {
            let off = i * 4
            pixels[off] = lutR[Int(pixels[off])]
            pixels[off + 1] = lutG[Int(pixels[off + 1])]
            pixels[off + 2] = lutB[Int(pixels[off + 2])]
        }

        guard let outCG = ctx.makeImage() else {
            return (cgImage, detectedCast)
        }
        return (outCG, detectedCast)
    }

    private static func percentileBounds(hist: [Int], total: Int) -> (Double, Double) {
        let lowTarget = max(1, Int(Double(total) * 0.015))
        let highTarget = max(1, Int(Double(total) * 0.985))
        var acc = 0
        var lo = 0
        var hi = 255
        var foundLo = false
        for i in 0..<256 {
            acc += hist[i]
            if !foundLo && acc >= lowTarget {
                lo = i
                foundLo = true
            }
            if acc >= highTarget {
                hi = i
                break
            }
        }
        if hi - lo < 18 {
            return (0.0, 255.0)
        }
        return (Double(lo), Double(hi))
    }

    private static func buildChannelLUT(lo: Double, hi: Double, strength: Double) -> [UInt8] {
        var lut = [UInt8](repeating: 0, count: 256)
        let span = max(18.0, hi - lo)
        let contrastBoost = 1.0 + 0.06 * strength
        for i in 0..<256 {
            let orig = Double(i)
            let stretched = max(0.0, min(255.0, ((orig - lo) / span) * 255.0))
            let blended = orig * (1.0 - strength) + stretched * strength
            let contrasted = ((blended / 255.0 - 0.5) * contrastBoost + 0.5) * 255.0
            lut[i] = UInt8(max(0, min(255, Int(contrasted.rounded()))))
        }
        return lut
    }

    /// Connected-component foreground photo segmentation against bright uniform scanner bed borders.
    private static func detectBedForegroundBoxes(cgImage: CGImage) -> [CGRect] {
        let maxSide = 256
        let scale = min(1.0, Double(maxSide) / Double(max(cgImage.width, cgImage.height)))
        let sw = max(16, Int((Double(cgImage.width) * scale).rounded()))
        let sh = max(16, Int((Double(cgImage.height) * scale).rounded()))

        var pixels = [UInt8](repeating: 255, count: sw * sh * 4)
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: &pixels,
            width: sw,
            height: sh,
            bitsPerComponent: 8,
            bytesPerRow: sw * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue
        ) else {
            return []
        }
        ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: sw, height: sh))

        // Estimate scanner bed luminance from perimeter pixels
        var borderLumaSum: Double = 0
        var borderCount = 0
        for x in 0..<sw {
            for y in [0, sh - 1] {
                let off = (y * sw + x) * 4
                let luma = 0.299 * Double(pixels[off]) + 0.587 * Double(pixels[off + 1]) + 0.114 * Double(pixels[off + 2])
                borderLumaSum += luma
                borderCount += 1
            }
        }
        let bedLuma = borderLumaSum / Double(max(1, borderCount))
        guard bedLuma >= 205.0 else { return [] }

        var mask = [Bool](repeating: false, count: sw * sh)
        let threshold = bedLuma - 28.0
        for y in 0..<sh {
            for x in 0..<sw {
                let off = (y * sw + x) * 4
                let luma = 0.299 * Double(pixels[off]) + 0.587 * Double(pixels[off + 1]) + 0.114 * Double(pixels[off + 2])
                if luma < threshold {
                    mask[y * sw + x] = true
                }
            }
        }

        var visited = [Bool](repeating: false, count: sw * sh)
        var boxes: [CGRect] = []
        let minArea = Int(Double(sw * sh) * 0.04)
        let maxArea = Int(Double(sw * sh) * 0.90)

        for y in 0..<sh {
            for x in 0..<sw {
                let start = y * sw + x
                if !mask[start] || visited[start] { continue }

                var queue = [start]
                visited[start] = true
                var qIdx = 0
                var minX = x, maxX = x, minY = y, maxY = y
                var count = 0

                while qIdx < queue.count {
                    let cur = queue[qIdx]
                    qIdx += 1
                    count += 1
                    let cx = cur % sw
                    let cy = cur / sw
                    if cx < minX { minX = cx }
                    if cx > maxX { maxX = cx }
                    if cy < minY { minY = cy }
                    if cy > maxY { maxY = cy }

                    if cx > 0 && mask[cur - 1] && !visited[cur - 1] { visited[cur - 1] = true; queue.append(cur - 1) }
                    if cx + 1 < sw && mask[cur + 1] && !visited[cur + 1] { visited[cur + 1] = true; queue.append(cur + 1) }
                    if cy > 0 && mask[cur - sw] && !visited[cur - sw] { visited[cur - sw] = true; queue.append(cur - sw) }
                    if cy + 1 < sh && mask[cur + sw] && !visited[cur + sw] { visited[cur + sw] = true; queue.append(cur + sw) }
                }

                let boxArea = (maxX - minX + 1) * (maxY - minY + 1)
                if count >= minArea && boxArea <= maxArea {
                    let sx = Double(cgImage.width) / Double(sw)
                    let sy = Double(cgImage.height) / Double(sh)
                    let rect = CGRect(
                        x: floor(Double(minX) * sx),
                        y: floor(Double(minY) * sy),
                        width: ceil(Double(maxX - minX + 1) * sx),
                        height: ceil(Double(maxY - minY + 1) * sy)
                    ).intersection(CGRect(x: 0, y: 0, width: cgImage.width, height: cgImage.height))
                    boxes.append(rect)
                }
            }
        }

        return boxes.sorted { lhs, rhs in
            if abs(lhs.minY - rhs.minY) > CGFloat(cgImage.height) * 0.12 {
                return lhs.minY < rhs.minY
            }
            return lhs.minX < rhs.minX
        }
    }

    private static func decodeUprightFullCGImage(source: CGImageSource) -> CGImage? {
        let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        let maxW = (props?[kCGImagePropertyPixelWidth] as? Int) ?? 4096
        let maxH = (props?[kCGImagePropertyPixelHeight] as? Int) ?? 4096
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: max(maxW, maxH),
            kCGImageSourceShouldCacheImmediately: true,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
            ?? CGImageSourceCreateImageAtIndex(source, 0, nil)
    }

    private static func encodeJPEGData(cgImage: CGImage, quality: Double) -> Data? {
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(
            data as CFMutableData,
            UTType.jpeg.identifier as CFString,
            1,
            nil
        ) else {
            return nil
        }
        let opts: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: quality]
        CGImageDestinationAddImage(dest, cgImage, opts as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { return nil }
        return data as Data
    }

    private static func writeJPEGPreservingMetadata(
        cgImage: CGImage,
        metadata: CGImageMetadata?,
        destinationURL: URL,
        quality: Double
    ) throws {
        guard let dest = CGImageDestinationCreateWithURL(
            destinationURL as CFURL,
            UTType.jpeg.identifier as CFString,
            1,
            nil
        ) else {
            throw RestorationError.destinationCreationFailed(destinationURL.path)
        }
        let opts: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: quality]
        if let metadata {
            CGImageDestinationAddImageAndMetadata(dest, cgImage, metadata, opts as CFDictionary)
        } else {
            CGImageDestinationAddImage(dest, cgImage, opts as CFDictionary)
        }
        guard CGImageDestinationFinalize(dest) else {
            throw RestorationError.writeFailed(destinationURL.path)
        }
    }

    private static func uniqueSiblingURL(directory: URL, baseName: String, ext: String) -> URL {
        let fm = FileManager.default
        var candidate = directory.appendingPathComponent("\(baseName).\(ext)")
        var suffix = 2
        while fm.fileExists(atPath: candidate.path) {
            candidate = directory.appendingPathComponent("\(baseName)_\(suffix).\(ext)")
            suffix += 1
        }
        return candidate
    }

    private static func rectIoU(_ a: CGRect, _ b: CGRect) -> CGFloat {
        let inter = a.intersection(b)
        if inter.isNull || inter.isEmpty { return 0 }
        let interArea = inter.width * inter.height
        let unionArea = a.width * a.height + b.width * b.height - interArea
        return unionArea > 0 ? interArea / unionArea : 0
    }
}
