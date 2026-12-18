import CoreGraphics
import Foundation
import ImageIO
import Vision

public struct FaceSuggestion: Codable, Sendable, Equatable {
    public var id: String
    public var filePath: String
    public var filename: String
    public var relativeFolder: String
    public var faceRegion: FaceRegion
    public var suggestedName: String
    public var confidence: Int // 0..100

    public init(
        id: String = UUID().uuidString,
        filePath: String,
        filename: String,
        relativeFolder: String,
        faceRegion: FaceRegion,
        suggestedName: String,
        confidence: Int
    ) {
        self.id = id
        self.filePath = filePath
        self.filename = filename
        self.relativeFolder = relativeFolder
        self.faceRegion = faceRegion
        self.suggestedName = suggestedName
        self.confidence = confidence
    }
}

/// On-device face similarity matcher powered by Apple Vision (`VNDetectFaceRectanglesRequest` + `VNGenerateImageFeaturePrintRequest`).
public enum FaceMatcher {
    private struct ReferencePrint {
        let name: String
        let print: VNFeaturePrintObservation
    }

    /// Generates a portrait-cropped JPEG thumbnail centered on a normalized MWG-RS face region `(x, y, w, h)`.
    public static func createCroppedFaceJPEG(
        forFilePath filePath: String,
        x: Double,
        y: Double,
        width: Double,
        height: Double,
        maxPixelSize: Int = 220
    ) -> Data? {
        guard let cropped = cropFaceCGImage(
            filePath: filePath,
            x: x,
            y: y,
            width: width,
            height: height,
            decodeMaxSize: 1200,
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

    /// Suggests names for unnamed faces across `items` by comparing Apple Vision feature prints against already-named faces.
    public static func suggestFaces(for items: [MediaMetadataSummary], maxPhotosToScan: Int = 120) -> [FaceSuggestion] {
        let photos = items.filter { $0.mediaKind == .photo }
        guard !photos.isEmpty else { return [] }

        // 1. Build reference feature prints from all already-named face regions (up to 4 exemplars per person for speed).
        var exemplarsPerName: [String: Int] = [:]
        var references: [ReferencePrint] = []

        for photo in photos {
            for region in photo.faceRegions {
                let cleanName = region.name.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !cleanName.isEmpty else { continue }
                let key = cleanName.lowercased()
                let count = exemplarsPerName[key] ?? 0
                if count >= 4 { continue }
                if let crop = cropFaceCGImage(
                    filePath: photo.filePath,
                    x: region.x,
                    y: region.y,
                    width: region.width,
                    height: region.height,
                    decodeMaxSize: 900,
                    paddingFactor: 1.15
                ), let featurePrint = computeFeaturePrint(for: crop) {
                    references.append(ReferencePrint(name: cleanName, print: featurePrint))
                    exemplarsPerName[key] = count + 1
                }
            }
        }

        guard !references.isEmpty else { return [] }

        // 2. Scan photos for unnamed faces (existing unnamed XMP regions or newly Vision-detected faces).
        var suggestions: [FaceSuggestion] = []
        var scannedCount = 0

        for photo in photos {
            if scannedCount >= maxPhotosToScan { break }
            scannedCount += 1

            let namedRegions = photo.faceRegions.filter {
                !$0.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            }
            var unnamedRegions = photo.faceRegions.filter {
                $0.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            }

            if photo.faceRegions.isEmpty {
                let detected = FaceDetector.detectFaces(inFilePath: photo.filePath)
                unnamedRegions = detected.filter { candidate in
                    !namedRegions.contains { existing in
                        abs(existing.x - candidate.x) < (existing.width + candidate.width) * 0.35 &&
                        abs(existing.y - candidate.y) < (existing.height + candidate.height) * 0.35
                    }
                }
            }

            guard !unnamedRegions.isEmpty else { continue }

            let alreadyNamedInPhoto = Set(namedRegions.map { $0.name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() })

            for region in unnamedRegions {
                guard let crop = cropFaceCGImage(
                    filePath: photo.filePath,
                    x: region.x,
                    y: region.y,
                    width: region.width,
                    height: region.height,
                    decodeMaxSize: 900,
                    paddingFactor: 1.15
                ), let targetPrint = computeFeaturePrint(for: crop) else {
                    continue
                }

                // Compute best average/min distance per person.
                var bestDistanceByPerson: [String: (name: String, distance: Float)] = [:]
                for ref in references {
                    let key = ref.name.lowercased()
                    if alreadyNamedInPhoto.contains(key) { continue }
                    var dist: Float = 999
                    if (try? targetPrint.computeDistance(&dist, to: ref.print)) != nil {
                        if let current = bestDistanceByPerson[key] {
                            if dist < current.distance {
                                bestDistanceByPerson[key] = (ref.name, dist)
                            }
                        } else {
                            bestDistanceByPerson[key] = (ref.name, dist)
                        }
                    }
                }

                guard let winner = bestDistanceByPerson.values.min(by: { $0.distance < $1.distance }) else {
                    continue
                }

                // VNFeaturePrintObservation cosine/L2 distance on face crops: < 0.78 is a solid visual match.
                let threshold: Float = 0.78
                guard winner.distance <= threshold else { continue }

                let rawScore = max(0.0, min(1.0, Double(1.0 - (winner.distance / 1.15))))
                let confidence = max(55, min(99, Int((rawScore * 100.0).rounded())))

                var suggestedRegion = region
                suggestedRegion.name = winner.name

                suggestions.append(FaceSuggestion(
                    filePath: photo.filePath,
                    filename: photo.filename,
                    relativeFolder: photo.relativeFolder,
                    faceRegion: suggestedRegion,
                    suggestedName: winner.name,
                    confidence: confidence
                ))
            }
        }

        return suggestions.sorted { lhs, rhs in
            if lhs.suggestedName != rhs.suggestedName {
                return lhs.suggestedName.localizedStandardCompare(rhs.suggestedName) == .orderedAscending
            }
            return lhs.confidence > rhs.confidence
        }
    }

    private static func cropFaceCGImage(
        filePath: String,
        x: Double,
        y: Double,
        width: Double,
        height: Double,
        decodeMaxSize: Int,
        paddingFactor: Double
    ) -> CGImage? {
        let url = URL(fileURLWithPath: filePath)
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else {
            return nil
        }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: decodeMaxSize,
            kCGImageSourceShouldCache: false,
        ]
        guard let fullImg = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
            return nil
        }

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

    private static func computeFeaturePrint(for cgImage: CGImage) -> VNFeaturePrintObservation? {
        let request = VNGenerateImageFeaturePrintRequest()
        let handler = VNImageRequestHandler(cgImage: cgImage, orientation: .up, options: [:])
        do {
            try handler.perform([request])
            return request.results?.first as? VNFeaturePrintObservation
        } catch {
            return nil
        }
    }
}
