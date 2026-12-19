import CoreGraphics
import Foundation
import ImageIO
import Vision

public struct FaceSuggestion: Codable, Sendable, Equatable {
    public var id: String
    public var dismissKey: String
    public var filePath: String
    public var filename: String
    public var relativeFolder: String
    public var modifiedAtUnixMs: Int64
    public var faceRegion: FaceRegion
    public var suggestedName: String
    public var confidence: Int // 0..100
    public var visualDuplicateGroupID: String?

    public init(
        id: String = UUID().uuidString,
        dismissKey: String = "",
        filePath: String,
        filename: String,
        relativeFolder: String,
        modifiedAtUnixMs: Int64 = 0,
        faceRegion: FaceRegion,
        suggestedName: String,
        confidence: Int,
        visualDuplicateGroupID: String? = nil
    ) {
        self.id = id
        self.dismissKey = dismissKey
        self.filePath = filePath
        self.filename = filename
        self.relativeFolder = relativeFolder
        self.modifiedAtUnixMs = modifiedAtUnixMs
        self.faceRegion = faceRegion
        self.suggestedName = suggestedName
        self.confidence = confidence
        self.visualDuplicateGroupID = visualDuplicateGroupID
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

    /// Suggests names for unnamed faces across locally downloaded `items` by comparing Apple Vision feature prints against already-named faces.
    /// Decodes each photo at most once in memory (instead of per-face disk re-decodes) and imposes no silent 120-photo cutoff unless explicitly requested.
    public static func suggestFaces(for items: [MediaMetadataSummary], maxPhotosToScan: Int? = nil) -> [FaceSuggestion] {
        let photos = items.filter { $0.mediaKind == .photo && !$0.isCloudEvicted }
        guard !photos.isEmpty else { return [] }

        // 1. Build reference feature prints from already-named face regions (up to 4 exemplars per person, decoding each exemplar photo once).
        var exemplarsPerName: [String: Int] = [:]
        var references: [ReferencePrint] = []

        for photo in photos {
            let neededRegions = photo.faceRegions.filter { region in
                let clean = region.name.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !clean.isEmpty else { return false }
                return (exemplarsPerName[clean.lowercased()] ?? 0) < 4
            }
            guard !neededRegions.isEmpty,
                  let fullImg = FaceDetector.decodeUprightCGImage(inFilePath: photo.filePath, maxPixelSize: 1000) else {
                continue
            }

            for region in neededRegions {
                let cleanName = region.name.trimmingCharacters(in: .whitespacesAndNewlines)
                let key = cleanName.lowercased()
                let count = exemplarsPerName[key] ?? 0
                if count >= 4 { continue }
                if let crop = cropFromLoadedImage(
                    fullImg,
                    x: region.x,
                    y: region.y,
                    width: region.width,
                    height: region.height,
                    paddingFactor: 1.15
                ), let featurePrint = computeFeaturePrint(for: crop) {
                    references.append(ReferencePrint(name: cleanName, print: featurePrint))
                    exemplarsPerName[key] = count + 1
                }
            }
        }

        guard !references.isEmpty else { return [] }

        // 2. Scan downloaded photos for unnamed faces, decoding each candidate photo at most once.
        var suggestions: [FaceSuggestion] = []
        var scannedCount = 0

        for photo in photos {
            if let cap = maxPhotosToScan, scannedCount >= cap { break }
            scannedCount += 1

            let namedRegions = photo.faceRegions.filter {
                !$0.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            }
            var unnamedRegions = photo.faceRegions.filter {
                $0.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            }

            var cachedFullImage: CGImage?
            if photo.faceRegions.isEmpty {
                guard let decoded = FaceDetector.decodeUprightCGImage(inFilePath: photo.filePath, maxPixelSize: 1200) else {
                    continue
                }
                cachedFullImage = decoded
                let detected = FaceDetector.detectFaces(inCGImage: decoded)
                unnamedRegions = detected.filter { candidate in
                    !namedRegions.contains { existing in
                        FaceDetector.regionsOverlap(existing, candidate)
                    }
                }
            }

            guard !unnamedRegions.isEmpty else { continue }
            guard let fullImg = cachedFullImage ?? FaceDetector.decodeUprightCGImage(inFilePath: photo.filePath, maxPixelSize: 1000) else {
                continue
            }

            let alreadyNamedInPhoto = Set(namedRegions.map { $0.name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() })

            for region in unnamedRegions {
                guard let crop = cropFromLoadedImage(
                    fullImg,
                    x: region.x,
                    y: region.y,
                    width: region.width,
                    height: region.height,
                    paddingFactor: 1.15
                ), let targetPrint = computeFeaturePrint(for: crop) else {
                    continue
                }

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
