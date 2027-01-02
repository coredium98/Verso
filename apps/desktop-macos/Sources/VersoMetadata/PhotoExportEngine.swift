import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// How the copies are made.
public struct PhotoExportOptions: Equatable, Sendable {
    public enum Format: String, CaseIterable, Sendable {
        case jpeg
        case heic
        /// The same file, without any conversion.
        case original
    }

    public var format: Format
    /// The longest side, in pixels. The size of the photo without it.
    public var longestSide: Int?
    /// The date of the file becomes the one of the photo.
    public var datesFiles: Bool

    public init(format: Format = .jpeg, longestSide: Int? = nil, datesFiles: Bool = true) {
        self.format = format
        self.longestSide = longestSide
        self.datesFiles = datesFiles
    }
}

public struct PhotoExportResult: Equatable, Sendable {
    public let exportedCount: Int
    public let failedCount: Int
    public let destinationDirectory: String
    public let firstFailure: PhotoExportFailure?

    public init(
        exportedCount: Int,
        failedCount: Int,
        destinationDirectory: String,
        firstFailure: PhotoExportFailure?
    ) {
        self.exportedCount = exportedCount
        self.failedCount = failedCount
        self.destinationDirectory = destinationDirectory
        self.firstFailure = firstFailure
    }
}

/// Why a photo has no copy. The name is the one of its file.
public enum PhotoExportFailure: Error, Equatable, Sendable {
    case missing(String)
    case unreadable(String)
    case notWritten(String)
    /// What macOS says.
    case other(String)
}

/// Makes copies to share. They keep everything that the photos say: dates, places, people and captions.
public enum PhotoExportEngine {
    /// Stops after the current photo when its task is cancelled. `progress` tells how many photos are done.
    public static func export(
        _ filePaths: [String],
        to destinationDirURL: URL,
        options: PhotoExportOptions,
        core: SharedCore,
        progress: @Sendable (Int) -> Void = { _ in }
    ) -> PhotoExportResult {
        let fm = FileManager.default
        do {
            try fm.createDirectory(at: destinationDirURL, withIntermediateDirectories: true)
        } catch {
            return PhotoExportResult(
                exportedCount: 0,
                failedCount: filePaths.count,
                destinationDirectory: destinationDirURL.path,
                firstFailure: .other(error.localizedDescription)
            )
        }

        var exported = 0
        var failed = 0
        var firstFailure: PhotoExportFailure?

        for (index, rawPath) in filePaths.enumerated() {
            if Task.isCancelled { break }
            defer { progress(index + 1) }
            let srcURL = URL(fileURLWithPath: rawPath)
            guard fm.fileExists(atPath: srcURL.path) else {
                failed += 1
                firstFailure = firstFailure ?? .missing(srcURL.lastPathComponent)
                continue
            }

            let inspected = MetadataReader(core: core).readAgain([srcURL.path]).first
            let historicalDate = options.datesFiles
                ? Self.parseEXIFDateToFoundationDate(inspected?.captureDateRaw)
                : nil

            do {
                let outURL = try exportSingleFile(
                    sourceURL: srcURL,
                    destinationDirURL: destinationDirURL,
                    options: options
                )
                try core.carrySidecar(from: srcURL, to: outURL)
                if let historicalDate {
                    Self.applyFilesystemTimestamp(historicalDate, toFileURL: outURL)
                }
                exported += 1
            } catch {
                failed += 1
                firstFailure = firstFailure ?? error as? PhotoExportFailure ?? .other(error.localizedDescription)
            }
        }

        return PhotoExportResult(
            exportedCount: exported,
            failedCount: failed,
            destinationDirectory: destinationDirURL.path,
            firstFailure: firstFailure
        )
    }

    private static func exportSingleFile(
        sourceURL: URL,
        destinationDirURL: URL,
        options: PhotoExportOptions
    ) throws -> URL {
        let stem = sourceURL.deletingPathExtension().lastPathComponent
        let srcExt = sourceURL.pathExtension.isEmpty ? "jpg" : sourceURL.pathExtension

        if options.format == .original {
            let outURL = collisionSafeURL(in: destinationDirURL, stem: stem, ext: srcExt)
            try FileManager.default.copyItem(at: sourceURL, to: outURL)
            return outURL
        }

        let targetUTI: CFString
        let targetExt: String
        let compressionQuality: Double

        if options.format == .heic {
            targetUTI = UTType.heic.identifier as CFString
            targetExt = "heic"
            compressionQuality = 0.88
        } else {
            targetUTI = UTType.jpeg.identifier as CFString
            targetExt = "jpg"
            compressionQuality = 0.90
        }

        guard let source = CGImageSourceCreateWithURL(sourceURL as CFURL, nil) else {
            throw PhotoExportFailure.unreadable(sourceURL.lastPathComponent)
        }

        let existingMetadata = CGImageSourceCopyMetadataAtIndex(source, 0, nil)
        let existingProperties = (CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]) ?? [:]

        let decodedCGImage: CGImage
        if let maxPx = options.longestSide {
            let thumbOpts: [CFString: Any] = [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: maxPx,
                kCGImageSourceShouldCacheImmediately: true,
            ]
            guard let img = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbOpts as CFDictionary) else {
                throw PhotoExportFailure.unreadable(sourceURL.lastPathComponent)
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
                    throw PhotoExportFailure.unreadable(sourceURL.lastPathComponent)
                }
                decodedCGImage = img
            } else {
                guard let img = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
                    throw PhotoExportFailure.unreadable(sourceURL.lastPathComponent)
                }
                decodedCGImage = img
            }
        }

        let outURL = collisionSafeURL(in: destinationDirURL, stem: stem, ext: targetExt)
        guard let dest = CGImageDestinationCreateWithURL(outURL as CFURL, targetUTI, 1, nil) else {
            throw PhotoExportFailure.notWritten(outURL.lastPathComponent)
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
            throw PhotoExportFailure.notWritten(outURL.lastPathComponent)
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
