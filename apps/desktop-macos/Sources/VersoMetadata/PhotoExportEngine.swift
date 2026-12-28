import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

public struct PhotoExportRequestDTO: Codable, Sendable {
    public let filePaths: [String]
    public let destinationDirectory: String?
    public let format: String // "jpeg" | "heic" | "original"
    public let maxDimensionPx: Int?
    public let alignFilesystemDates: Bool

    public init(
        filePaths: [String],
        destinationDirectory: String? = nil,
        format: String = "jpeg",
        maxDimensionPx: Int? = nil,
        alignFilesystemDates: Bool = true
    ) {
        self.filePaths = filePaths
        self.destinationDirectory = destinationDirectory
        self.format = format
        self.maxDimensionPx = maxDimensionPx
        self.alignFilesystemDates = alignFilesystemDates
    }
}

public struct PhotoExportResultDTO: Codable, Sendable, Equatable {
    public let exportedCount: Int
    public let failedCount: Int
    public let destinationDirectory: String?
    public let firstError: String?

    public init(
        exportedCount: Int,
        failedCount: Int,
        destinationDirectory: String?,
        firstError: String?
    ) {
        self.exportedCount = exportedCount
        self.failedCount = failedCount
        self.destinationDirectory = destinationDirectory
        self.firstError = firstError
    }
}

private struct PhotoExportError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

/// Exports share-ready or Apple-Photos-ready copies (JPEG, HEIC, or lossless original copy)
/// while preserving 100% of embedded EXIF/IPTC/XMP/GPS/People/FaceRegions metadata and optionally
/// aligning the exported file's APFS Creation & Modification timestamps to `EXIF:DateTimeOriginal` (including pre-1970 dates).
public enum PhotoExportEngine {
    public static func exportBatch(
        filePaths: [String],
        toDirectory destinationDirURL: URL,
        format: String,
        maxDimensionPx: Int?,
        alignFilesystemDates: Bool,
        core: SharedCore
    ) -> PhotoExportResultDTO {
        let fm = FileManager.default
        do {
            try fm.createDirectory(at: destinationDirURL, withIntermediateDirectories: true)
        } catch {
            return PhotoExportResultDTO(
                exportedCount: 0,
                failedCount: filePaths.count,
                destinationDirectory: destinationDirURL.path,
                firstError: error.localizedDescription
            )
        }

        var exported = 0
        var failed = 0
        var firstErr: String?
        let normalizedFormat = format.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        for rawPath in filePaths where !rawPath.isEmpty {
            let srcURL = URL(fileURLWithPath: rawPath)
            guard fm.fileExists(atPath: srcURL.path) else {
                failed += 1
                if firstErr == nil { firstErr = "File not found: \(srcURL.lastPathComponent)" }
                continue
            }

            let inspected = MetadataReader(core: core).readAgain([srcURL.path]).first
            let historicalDate = alignFilesystemDates
                ? Self.parseEXIFDateToFoundationDate(inspected?.captureDateRaw)
                : nil

            do {
                let outURL = try exportSingleFile(
                    sourceURL: srcURL,
                    destinationDirURL: destinationDirURL,
                    format: normalizedFormat,
                    maxDimensionPx: maxDimensionPx
                )
                try core.carrySidecar(from: srcURL, to: outURL)
                if let historicalDate {
                    Self.applyFilesystemTimestamp(historicalDate, toFileURL: outURL)
                }
                exported += 1
            } catch {
                failed += 1
                if firstErr == nil {
                    firstErr = error.localizedDescription
                }
            }
        }

        return PhotoExportResultDTO(
            exportedCount: exported,
            failedCount: failed,
            destinationDirectory: destinationDirURL.path,
            firstError: firstErr
        )
    }

    private static func exportSingleFile(
        sourceURL: URL,
        destinationDirURL: URL,
        format: String,
        maxDimensionPx: Int?
    ) throws -> URL {
        let stem = sourceURL.deletingPathExtension().lastPathComponent
        let srcExt = sourceURL.pathExtension.isEmpty ? "jpg" : sourceURL.pathExtension

        if format == "original" {
            let outURL = collisionSafeURL(in: destinationDirURL, stem: stem, ext: srcExt)
            try FileManager.default.copyItem(at: sourceURL, to: outURL)
            return outURL
        }

        let targetUTI: CFString
        let targetExt: String
        let compressionQuality: Double

        if format == "heic" {
            targetUTI = UTType.heic.identifier as CFString
            targetExt = "heic"
            compressionQuality = 0.88
        } else {
            targetUTI = UTType.jpeg.identifier as CFString
            targetExt = "jpg"
            compressionQuality = 0.90
        }

        guard let source = CGImageSourceCreateWithURL(sourceURL as CFURL, nil) else {
            throw PhotoExportError(message: "Unsupported format: \(srcExt)")
        }

        let existingMetadata = CGImageSourceCopyMetadataAtIndex(source, 0, nil)
        let existingProperties = (CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]) ?? [:]

        let decodedCGImage: CGImage
        if let maxPx = maxDimensionPx, maxPx >= 400 {
            let thumbOpts: [CFString: Any] = [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: maxPx,
                kCGImageSourceShouldCacheImmediately: true,
            ]
            guard let img = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbOpts as CFDictionary) else {
                throw PhotoExportError(message: "Could not decode \(sourceURL.lastPathComponent)")
            }
            decodedCGImage = img
        } else {
            // Decode full resolution with upright EXIF orientation baked into pixels
            let propsW = (existingProperties[kCGImagePropertyPixelWidth] as? Int) ?? 0
            let propsH = (existingProperties[kCGImagePropertyPixelHeight] as? Int) ?? 0
            let maxSide = max(propsW, propsH)
            if maxSide > 0 {
                let uprightOpts: [CFString: Any] = [
                    kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceCreateThumbnailWithTransform: true,
                    kCGImageSourceThumbnailMaxPixelSize: maxSide,
                    kCGImageSourceShouldCacheImmediately: true,
                ]
                guard let img = CGImageSourceCreateThumbnailAtIndex(source, 0, uprightOpts as CFDictionary) else {
                    throw PhotoExportError(message: "Could not decode \(sourceURL.lastPathComponent)")
                }
                decodedCGImage = img
            } else {
                guard let img = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
                    throw PhotoExportError(message: "Could not decode \(sourceURL.lastPathComponent)")
                }
                decodedCGImage = img
            }
        }

        let outURL = collisionSafeURL(in: destinationDirURL, stem: stem, ext: targetExt)
        guard let dest = CGImageDestinationCreateWithURL(outURL as CFURL, targetUTI, 1, nil) else {
            throw PhotoExportError(message: "Could not create destination \(outURL.lastPathComponent)")
        }

        // Preserve all EXIF/IPTC/GPS dictionaries while resetting orientation to 1 (pixels are already upright)
        var mergedProps = existingProperties
        mergedProps[kCGImagePropertyOrientation] = 1
        if var tiffDict = mergedProps[kCGImagePropertyTIFFDictionary] as? [CFString: Any] {
            tiffDict[kCGImagePropertyTIFFOrientation] = 1
            mergedProps[kCGImagePropertyTIFFDictionary] = tiffDict
        }
        mergedProps[kCGImageDestinationLossyCompressionQuality] = compressionQuality

        if let meta = existingMetadata,
           let mutableMeta = CGImageMetadataCreateMutableCopy(meta) {
            CGImageMetadataSetValueWithPath(mutableMeta, nil, "tiff:Orientation" as CFString, "1" as CFString)
            CGImageDestinationAddImageAndMetadata(dest, decodedCGImage, mutableMeta, mergedProps as CFDictionary)
        } else {
            CGImageDestinationAddImage(dest, decodedCGImage, mergedProps as CFDictionary)
        }

        guard CGImageDestinationFinalize(dest) else {
            try? FileManager.default.removeItem(at: outURL)
            throw PhotoExportError(message: "Could not finalize \(outURL.lastPathComponent)")
        }

        return outURL
    }

    private static func collisionSafeURL(in directory: URL, stem: String, ext: String) -> URL {
        let fm = FileManager.default
        let primary = directory.appendingPathComponent("\(stem).\(ext)")
        if !fm.fileExists(atPath: primary.path) {
            return primary
        }
        var counter = 2
        while counter < 10_000 {
            let candidate = directory.appendingPathComponent("\(stem) (\(counter)).\(ext)")
            if !fm.fileExists(atPath: candidate.path) {
                return candidate
            }
            counter += 1
        }
        return directory.appendingPathComponent("\(stem)-\(UUID().uuidString.prefix(6)).\(ext)")
    }

    /// Parses EXIF `"YYYY:MM:DD HH:MM:SS"` or ISO `"YYYY-MM-DD..."` (including pre-1970 dates such as `1948:05:12 12:00:00`) into a `Date`.
    public static func parseEXIFDateToFoundationDate(_ raw: String?) -> Date? {
        guard let raw = raw?.trimmingCharacters(in: .whitespacesAndNewlines),
              raw.count >= 4 else {
            return nil
        }

        // Match YYYY[:/-]MM[:/-]DD optional HH:MM:SS
        let pattern = #"^(\d{4})(?:[:\-/](\d{1,2}))?(?:[:\-/](\d{1,2}))?(?:[T\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?"#
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let match = regex.firstMatch(in: raw, range: NSRange(raw.startIndex..<raw.endIndex, in: raw)),
              let yRange = Range(match.range(at: 1), in: raw),
              let year = Int(raw[yRange]),
              (1850...2099).contains(year) else {
            return nil
        }

        func intGroup(_ idx: Int, fallback: Int) -> Int {
            guard match.range(at: idx).location != NSNotFound,
                  let r = Range(match.range(at: idx), in: raw),
                  let v = Int(raw[r]) else {
                return fallback
            }
            return v
        }

        var comps = DateComponents()
        comps.calendar = Calendar(identifier: .gregorian)
        comps.timeZone = TimeZone.current
        comps.year = year
        comps.month = min(max(intGroup(2, fallback: 7), 1), 12)
        comps.day = min(max(intGroup(3, fallback: 1), 1), 31)
        comps.hour = min(max(intGroup(4, fallback: 12), 0), 23)
        comps.minute = min(max(intGroup(5, fallback: 0), 0), 59)
        comps.second = min(max(intGroup(6, fallback: 0), 0), 59)

        return comps.date
    }

    public static func applyFilesystemTimestamp(_ date: Date, toFileURL fileURL: URL) {
        try? FileManager.default.setAttributes(
            [
                .creationDate: date,
                .modificationDate: date,
            ],
            ofItemAtPath: fileURL.path
        )
    }
}
