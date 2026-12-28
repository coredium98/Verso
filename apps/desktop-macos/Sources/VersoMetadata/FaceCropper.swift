import CoreGraphics
import Foundation
import ImageIO

/// Cuts the portrait of one face out of a photo.
public enum FaceCropper {
    /// Generates a portrait-cropped JPEG thumbnail centered on a normalized MWG-RS face region `(x, y, w, h)`.
    public static func createCroppedFaceJPEG(
        forFilePath filePath: String,
        x: Double,
        y: Double,
        width: Double,
        height: Double,
        maxPixelSize: Int = 220
    ) -> Data? {
        guard let fullImg = FaceDetector.decodeUprightCGImage(inFilePath: filePath, maxPixelSize: 1200),
              let cropped = cropFromLoadedImage(
                fullImg,
                x: x,
                y: y,
                width: width,
                height: height,
                paddingFactor: 1.45
              ) else {
            return nil
        }

        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil) else {
            return nil
        }
        let destOpts: [CFString: Any] = [
            kCGImageDestinationLossyCompressionQuality: 0.78,
            kCGImageDestinationImageMaxPixelSize: maxPixelSize,
        ]
        CGImageDestinationAddImage(dest, cropped, destOpts as CFDictionary)
        guard CGImageDestinationFinalize(dest) else {
            return nil
        }
        return data as Data
    }

    private static func cropFromLoadedImage(
        _ fullImg: CGImage,
        x: Double,
        y: Double,
        width: Double,
        height: Double,
        paddingFactor: Double
    ) -> CGImage? {
        let imgW = Double(fullImg.width)
        let imgH = Double(fullImg.height)
        guard imgW > 10, imgH > 10 else { return nil }

        let side = max(width * imgW, height * imgH) * paddingFactor
        let cx = x * imgW
        let cy = y * imgH
        let rectX = max(0.0, min(imgW - 10.0, cx - side / 2.0))
        let rectY = max(0.0, min(imgH - 10.0, cy - side / 2.0))
        let rectW = min(side, imgW - rectX)
        let rectH = min(side, imgH - rectY)

        let cropRect = CGRect(x: rectX, y: rectY, width: rectW, height: rectH).integral
        guard cropRect.width >= 8, cropRect.height >= 8 else { return nil }
        return fullImg.cropping(to: cropRect)
    }
}
