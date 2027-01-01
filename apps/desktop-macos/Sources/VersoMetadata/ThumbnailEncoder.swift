import Foundation
import ImageIO

/// JPEG thumbnails made with ImageIO.
public enum ThumbnailEncoder {
    /// Generates a fast, EXIF-oriented JPEG thumbnail (max `maxPixelSize` px) without loading full-resolution bitmaps into WebKit.
    public static func createThumbnailJPEG(forFilePath filePath: String, maxPixelSize: Int = 320) -> Data? {
        let url = URL(fileURLWithPath: filePath)
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else {
            return nil
        }

        let ext = url.pathExtension.lowercased()
        let likelyHasEmbeddedEXIFThumb = maxPixelSize <= 384 && (ext == "jpg" || ext == "jpeg" || ext == "heic" || ext == "heif" || ext == "tif" || ext == "tiff")

        var cgImage: CGImage?
        if likelyHasEmbeddedEXIFThumb {
            let fastOptions: [CFString: Any] = [
                kCGImageSourceCreateThumbnailFromImageIfAbsent: false,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
                kCGImageSourceShouldCache: false,
            ]
            if let embedded = CGImageSourceCreateThumbnailAtIndex(source, 0, fastOptions as CFDictionary),
               max(embedded.width, embedded.height) >= 120 {
                cgImage = embedded
            }
        }

        guard let finalImage = cgImage ?? picture(from: source, maxPixelSize: maxPixelSize) else {
            return nil
        }
        return encodeJPEG(cgImage: finalImage, maxPixelSize: maxPixelSize)
    }

    /// The picture itself, upright and ready to draw.
    public static func picture(forFilePath filePath: String, maxPixelSize: Int) -> CGImage? {
        CGImageSourceCreateWithURL(URL(fileURLWithPath: filePath) as CFURL, nil).flatMap {
            picture(from: $0, maxPixelSize: maxPixelSize)
        }
    }

    private static func picture(from source: CGImageSource, maxPixelSize: Int) -> CGImage? {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
            kCGImageSourceShouldCache: false,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }

    public static func encodeJPEG(cgImage: CGImage, maxPixelSize: Int) -> Data? {
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil) else {
            return nil
        }
        let quality: Double = maxPixelSize <= 384 ? 0.74 : 0.85
        let destOpts: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: quality]
        CGImageDestinationAddImage(dest, cgImage, destOpts as CFDictionary)
        guard CGImageDestinationFinalize(dest) else {
            return nil
        }
        return data as Data
    }
}
