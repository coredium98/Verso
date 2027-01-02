import CoreImage
import Foundation
import Vision

/// Reads where a photo was taken, with Apple Vision, only on this Mac. The model that groups the
/// photos of an event was learned with these exact readings: another size, or another version of
/// Vision's vectors, would make it less right.
enum SettingReader {
    private static let pixelSize = 1024
    private static let pictureSide = 128
    private static let peopleSide = 64
    /// Making one sets up the graphics card: once is enough for all the photos.
    private static let canvas = CIContext(options: [.cacheIntermediates: false])

    /// `nil` when the picture cannot be read.
    static func read(_ filePath: String) -> SettingReading? {
        autoreleasepool {
            FaceDetector.decodeUprightCGImage(inFilePath: filePath, maxPixelSize: pixelSize)
                .flatMap(read)
        }
    }

    static func read(_ image: CGImage) -> SettingReading? {
        let whole = vectorRequest()
        let parts = (0..<9).map { part in
            let (column, row) = (Double(part % 3), Double(part / 3))
            return vectorRequest(CGRect(x: column / 3, y: row / 3, width: 1.0 / 3, height: 1.0 / 3))
        }
        let people = VNGeneratePersonSegmentationRequest()
        people.qualityLevel = .balanced
        people.outputPixelFormat = kCVPixelFormatType_OneComponent8
        guard (try? VNImageRequestHandler(cgImage: image).perform([whole, people] + parts)) != nil,
              let wholeVector = vector(of: whole),
              let picture = smallPicture(image)
        else {
            return nil
        }
        let partVectors = parts.compactMap(vector)
        guard partVectors.count == parts.count else { return nil }
        return SettingReading(
            whole: wholeVector,
            parts: partVectors.reduce(Data(), +),
            picture: picture,
            people: smallMask(people.results?.first?.pixelBuffer)
        )
    }

    private static func vectorRequest(_ region: CGRect? = nil) -> VNGenerateImageFeaturePrintRequest {
        let request = VNGenerateImageFeaturePrintRequest()
        request.revision = VNGenerateImageFeaturePrintRequestRevision2
        if let region {
            request.regionOfInterest = region
        }
        return request
    }

    private static func vector(of request: VNGenerateImageFeaturePrintRequest) -> Data? {
        guard let found = request.results?.first as? VNFeaturePrintObservation,
              found.elementType == .float
        else {
            return nil
        }
        return found.data
    }

    private static func smallPicture(_ image: CGImage) -> Data? {
        let side = pictureSide
        var pixels = [UInt8](repeating: 0, count: side * side * 4)
        let isDrawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
            guard let canvas = CGContext(
                data: buffer.baseAddress,
                width: side,
                height: side,
                bitsPerComponent: 8,
                bytesPerRow: side * 4,
                space: CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
            ) else {
                return false
            }
            canvas.interpolationQuality = .high
            canvas.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
            return true
        }
        guard isDrawn else { return nil }
        return Data(pixels.enumerated().filter { $0.offset % 4 != 3 }.map(\.element))
    }

    /// Nobody when there is no mask.
    private static func smallMask(_ buffer: CVPixelBuffer?) -> Data {
        let side = peopleSide
        var bytes = [UInt8](repeating: 0, count: side * side)
        if let buffer {
            let mask = CIImage(cvPixelBuffer: buffer)
            let scale = CGAffineTransform(
                scaleX: CGFloat(side) / mask.extent.width,
                y: CGFloat(side) / mask.extent.height
            )
            canvas.render(
                mask.transformed(by: scale),
                toBitmap: &bytes,
                rowBytes: side,
                bounds: CGRect(x: 0, y: 0, width: side, height: side),
                format: .R8,
                colorSpace: nil
            )
        }
        return Data(bytes)
    }
}
