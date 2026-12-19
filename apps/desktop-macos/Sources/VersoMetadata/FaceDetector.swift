import Foundation
import ImageIO
import Vision

/// On-device Apple Vision face detector that returns MWG-RS normalized face regions (top-left center coordinates).
public enum FaceDetector {
    /// Standard MWG-RS center-box overlap tolerance shared across detection and suggestion merging.
    public static let duplicateOverlapRatio: Double = 0.35

    public static func regionsOverlap(_ a: FaceRegion, _ b: FaceRegion) -> Bool {
        abs(a.x - b.x) < (a.width + b.width) * duplicateOverlapRatio &&
        abs(a.y - b.y) < (a.height + b.height) * duplicateOverlapRatio
    }

    public static func decodeUprightCGImage(inFilePath filePath: String, maxPixelSize: Int = 1400) -> CGImage? {
        let url = URL(fileURLWithPath: filePath)
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else {
            return nil
        }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
            kCGImageSourceShouldCacheImmediately: true,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }

    public static func detectFaces(inFilePath filePath: String) -> [FaceRegion] {
        guard let cgImage = decodeUprightCGImage(inFilePath: filePath, maxPixelSize: 1600) else {
            return []
        }
        return detectFaces(inCGImage: cgImage)
    }

    public static func detectFaces(inCGImage cgImage: CGImage) -> [FaceRegion] {
        let request = VNDetectFaceRectanglesRequest()
        let handler = VNImageRequestHandler(cgImage: cgImage, orientation: .up, options: [:])
        do {
            try handler.perform([request])
        } catch {
            return []
        }

        guard let observations = request.results, !observations.isEmpty else {
            return []
        }

        // Convert Vision bottom-left boundingBox to MWG-RS top-left center coordinates.
        let regions: [FaceRegion] = observations.enumerated().map { idx, obs in
            let box = obs.boundingBox
            let cx = min(max(Double(box.midX), 0.0), 1.0)
            let cy = min(max(1.0 - Double(box.midY), 0.0), 1.0)
            let w = min(max(Double(box.width), 0.02), 1.0)
            let h = min(max(Double(box.height), 0.02), 1.0)
            return FaceRegion(
                id: "vision-\(idx + 1)-\(UUID().uuidString.prefix(6))",
                name: "",
                x: cx,
                y: cy,
                width: w,
                height: h,
                source: "vision"
            )
        }

        // Sort left-to-right for predictable numbering.
        return regions.sorted { $0.x < $1.x }
    }
}
