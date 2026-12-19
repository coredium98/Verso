import Foundation
import ImageIO
import VersoCore

public enum MetadataWriteError: Error, LocalizedError, Sendable {
    case fileNotFound(String)
    case unsupportedFormat(String)
    case imageIOFailed(String)
    case exifToolFailed(String)

    public var errorDescription: String? {
        switch self {
        case .fileNotFound(let path): return "File not found: \(path)"
        case .unsupportedFormat(let ext): return "Metadata writing is not supported for .\(ext) without ExifTool"
        case .imageIOFailed(let msg): return "ImageIO metadata write failed: \(msg)"
        case .exifToolFailed(let msg): return "ExifTool metadata write failed: \(msg)"
        }
    }
}

/// Lossless, atomic metadata writer supporting ExifTool (when installed/bundled) with a zero-dependency Apple ImageIO fallback.
public enum MediaMetadataWriter {
    public static func locateExifTool() -> String? {
        let candidates = [
            Bundle.main.resourceURL?.appendingPathComponent("exiftool").path,
            "/opt/homebrew/bin/exiftool",
            "/usr/local/bin/exiftool",
            "/usr/bin/exiftool",
        ].compactMap { $0 }

        let fm = FileManager.default
        return candidates.first { fm.isExecutableFile(atPath: $0) }
    }

    /// Writes `patch` to `filePath` without re-encoding image pixels.
    /// Uses ExifTool when available for EXIF/IPTC tags, and always preserves `faceRegions` (MWG-RS XMP) via lossless Apple ImageIO so face boxes are never dropped.
    public static func apply(_ patch: MediaMetadataPatch, toFilePath filePath: String) throws {
        let url = URL(fileURLWithPath: filePath).standardizedFileURL
        guard FileManager.default.fileExists(atPath: url.path) else {
            throw MetadataWriteError.fileNotFound(url.path)
        }
        defer {
            MetadataCache.shared.invalidate(filePath: url.path)
        }

        if let exifToolPath = locateExifTool() {
            if hasNonFaceFields(patch) {
                try applyWithExifTool(exifToolPath: exifToolPath, patch: patch, filePaths: [url.path])
            }
            if let faces = patch.faceRegions {
                // ExifTool CLI flags below do not write nested MWG-RS structures; write faceRegions losslessly via ImageIO
                let faceOnlyPatch = MediaMetadataPatch(
                    people: hasNonFaceFields(patch) ? nil : patch.people,
                    faceRegions: faces
                )
                try applyWithImageIO(patch: faceOnlyPatch, fileURL: url)
            }
            return
        }

        try applyWithImageIO(patch: patch, fileURL: url)
    }

    /// Writes a uniform `patch` across `filePaths` in a single batched ExifTool invocation when available (avoiding N separate Perl startups),
    /// falling back to per-file lossless ImageIO when ExifTool is absent or when writing MWG-RS `faceRegions`.
    public static func applyBatch(_ patch: MediaMetadataPatch, toFilePaths filePaths: [String]) throws {
        let existingURLs = filePaths
            .map { URL(fileURLWithPath: $0).standardizedFileURL }
            .filter { FileManager.default.fileExists(atPath: $0.path) }
        guard !existingURLs.isEmpty else { return }
        defer {
            for url in existingURLs {
                MetadataCache.shared.invalidate(filePath: url.path)
            }
        }

        if let exifToolPath = locateExifTool() {
            if hasNonFaceFields(patch) {
                try applyWithExifTool(
                    exifToolPath: exifToolPath,
                    patch: patch,
                    filePaths: existingURLs.map(\.path)
                )
            }
            if let faces = patch.faceRegions {
                let faceOnlyPatch = MediaMetadataPatch(
                    people: hasNonFaceFields(patch) ? nil : patch.people,
                    faceRegions: faces
                )
                for url in existingURLs {
                    try applyWithImageIO(patch: faceOnlyPatch, fileURL: url)
                }
            }
            return
        }

        for url in existingURLs {
            try applyWithImageIO(patch: patch, fileURL: url)
        }
    }

    private static func hasNonFaceFields(_ patch: MediaMetadataPatch) -> Bool {
        if let d = patch.exifDateString, !d.isEmpty { return true }
        if let d = patch.iptcDateString, !d.isEmpty { return true }
        if patch.gps != nil { return true }
        if patch.city != nil { return true }
        if patch.state != nil { return true }
        if patch.country != nil { return true }
        if patch.sublocation != nil { return true }
        if patch.caption != nil { return true }
        if patch.people != nil && patch.faceRegions == nil { return true }
        if patch.people != nil && patch.faceRegions != nil { return true }
        return false
    }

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

        if cgImage == nil {
            let options: [CFString: Any] = [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
                kCGImageSourceShouldCache: false,
            ]
            cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
        }

        guard let finalImage = cgImage else {
            return nil
        }
        return encodeJPEG(cgImage: finalImage, maxPixelSize: maxPixelSize)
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

    // MARK: - Lossless ImageIO Writer (copies compressed image stream without pixel re-encoding)

    private static func applyWithImageIO(patch: MediaMetadataPatch, fileURL: URL) throws {
        guard let source = CGImageSourceCreateWithURL(fileURL as CFURL, nil),
              let uti = CGImageSourceGetType(source) else {
            throw MetadataWriteError.unsupportedFormat(fileURL.pathExtension)
        }

        let mutableMeta: CGMutableImageMetadata
        if let existing = CGImageSourceCopyMetadataAtIndex(source, 0, nil),
           let copy = CGImageMetadataCreateMutableCopy(existing) {
            mutableMeta = copy
        } else {
            mutableMeta = CGImageMetadataCreateMutable()
        }

        // Register IPTC Core + MWG Regions namespaces for Sublocation and Face Regions support.
        var regErr: Unmanaged<CFError>?
        CGImageMetadataRegisterNamespaceForPrefix(
            mutableMeta,
            "http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/" as CFString,
            "Iptc4xmpCore" as CFString,
            &regErr
        )
        CGImageMetadataRegisterNamespaceForPrefix(
            mutableMeta,
            "http://www.metadataworkinggroup.com/schemas/regions/" as CFString,
            "mwg-rs" as CFString,
            &regErr
        )
        CGImageMetadataRegisterNamespaceForPrefix(
            mutableMeta,
            "http://ns.adobe.com/xmp/sType/Area#" as CFString,
            "stArea" as CFString,
            &regErr
        )
        CGImageMetadataRegisterNamespaceForPrefix(
            mutableMeta,
            "http://ns.adobe.com/xmp/sType/Dimensions#" as CFString,
            "stDim" as CFString,
            &regErr
        )

        if let exifDate = patch.exifDateString, !exifDate.isEmpty {
            // Convert "YYYY:MM:DD HH:MM:SS" -> ISO "YYYY-MM-DDTHH:MM:SS" for XMP/CGImageMetadata.
            let isoDate = Self.exifToXMPDate(exifDate)
            CGImageMetadataSetValueWithPath(mutableMeta, nil, "exif:DateTimeOriginal" as CFString, isoDate as CFString)
            CGImageMetadataSetValueWithPath(mutableMeta, nil, "photoshop:DateCreated" as CFString, isoDate as CFString)
            CGImageMetadataSetValueWithPath(mutableMeta, nil, "xmp:CreateDate" as CFString, isoDate as CFString)
        }

        if let gps = patch.gps {
            let latStr = Self.formatEXIFGPS(abs(gps.latitude), positive: gps.latitude >= 0, posRef: "N", negRef: "S")
            let lonStr = Self.formatEXIFGPS(abs(gps.longitude), positive: gps.longitude >= 0, posRef: "E", negRef: "W")
            CGImageMetadataSetValueWithPath(mutableMeta, nil, "exif:GPSLatitude" as CFString, latStr as CFString)
            CGImageMetadataSetValueWithPath(mutableMeta, nil, "exif:GPSLongitude" as CFString, lonStr as CFString)
            CGImageMetadataSetValueWithPath(mutableMeta, nil, "exif:GPSLatitudeRef" as CFString, (gps.latitude < 0 ? "S" : "N") as CFString)
            CGImageMetadataSetValueWithPath(mutableMeta, nil, "exif:GPSLongitudeRef" as CFString, (gps.longitude < 0 ? "W" : "E") as CFString)
        }

        if let city = patch.city {
            CGImageMetadataSetValueWithPath(mutableMeta, nil, "photoshop:City" as CFString, city as CFString)
        }
        if let state = patch.state {
            CGImageMetadataSetValueWithPath(mutableMeta, nil, "photoshop:State" as CFString, state as CFString)
        }
        if let country = patch.country {
            CGImageMetadataSetValueWithPath(mutableMeta, nil, "photoshop:Country" as CFString, country as CFString)
        }
        if let sublocation = patch.sublocation {
            CGImageMetadataSetValueWithPath(mutableMeta, nil, "Iptc4xmpCore:Location" as CFString, sublocation as CFString)
        }
        if let caption = patch.caption {
            CGImageMetadataSetValueWithPath(mutableMeta, nil, "dc:description" as CFString, caption as CFString)
        }
        if let people = patch.people {
            let cleaned = people.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
            CGImageMetadataSetValueWithPath(mutableMeta, nil, "dc:subject" as CFString, cleaned as CFArray)
        }

        if let faceRegions = patch.faceRegions {
            // Replace existing MWG-RS region tree cleanly before writing updated regions.
            CGImageMetadataRemoveTagWithPath(mutableMeta, nil, "mwg-rs:Regions" as CFString)
            if !faceRegions.isEmpty, let regionsTag = Self.buildMWGRegionsTag(faceRegions) {
                CGImageMetadataSetTagWithPath(mutableMeta, nil, "mwg-rs:Regions" as CFString, regionsTag)
            }
        }

        let dirURL = fileURL.deletingLastPathComponent()
        let tmpName = ".verso-meta-\(UUID().uuidString).\(fileURL.pathExtension)"
        let tmpURL = dirURL.appendingPathComponent(tmpName)
        defer { try? FileManager.default.removeItem(at: tmpURL) }

        guard let destination = CGImageDestinationCreateWithURL(tmpURL as CFURL, uti, 1, nil) else {
            throw MetadataWriteError.imageIOFailed("Could not open destination for \(fileURL.lastPathComponent)")
        }

        let options: [CFString: Any] = [
            kCGImageDestinationMetadata: mutableMeta,
            kCGImageDestinationMergeMetadata: true,
        ]
        var cfError: Unmanaged<CFError>?
        let ok = CGImageDestinationCopyImageSource(
            destination,
            source,
            options as CFDictionary,
            &cfError
        )
        guard ok else {
            let errDesc = cfError?.takeRetainedValue().localizedDescription ?? "Unknown ImageIO error"
            throw MetadataWriteError.imageIOFailed(errDesc)
        }

        _ = try FileManager.default.replaceItemAt(fileURL, withItemAt: tmpURL)
    }

    /// Losslessly rotates an image by updating its EXIF/TIFF `Orientation` tag via `CGImageDestinationCopyImageSource`
    /// without decoding or re-encoding the compressed pixel stream. Returns the previous EXIF orientation (`1...8`) for Undo.
    @discardableResult
    public static func rotateLossless(filePath: String, degreesClockwise: Int) throws -> Int {
        let normalizedDeg = ((degreesClockwise % 360) + 360) % 360
        let url = URL(fileURLWithPath: filePath).standardizedFileURL
        guard FileManager.default.fileExists(atPath: url.path) else {
            throw MetadataWriteError.fileNotFound(url.path)
        }
        guard normalizedDeg == 90 || normalizedDeg == 180 || normalizedDeg == 270 else {
            return 1
        }
        defer {
            MetadataCache.shared.invalidate(filePath: url.path)
        }

        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
              let uti = CGImageSourceGetType(source) else {
            throw MetadataWriteError.unsupportedFormat(url.pathExtension)
        }

        let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        let currentOrientation = (props?[kCGImagePropertyOrientation] as? Int)
            ?? ((props?[kCGImagePropertyTIFFDictionary] as? [CFString: Any])?[kCGImagePropertyTIFFOrientation] as? Int)
            ?? 1

        let steps = normalizedDeg / 90
        var nextOrientation = currentOrientation
        for _ in 0..<steps {
            nextOrientation = Self.rotateOrientation90Clockwise(nextOrientation)
        }

        try setExactEXIFOrientation(fileURL: url, source: source, uti: uti, orientation: nextOrientation)
        return currentOrientation
    }

    public static func restoreEXIFOrientation(filePath: String, orientation: Int) throws {
        let url = URL(fileURLWithPath: filePath).standardizedFileURL
        guard FileManager.default.fileExists(atPath: url.path),
              (1...8).contains(orientation),
              let source = CGImageSourceCreateWithURL(url as CFURL, nil),
              let uti = CGImageSourceGetType(source) else {
            return
        }
        defer {
            MetadataCache.shared.invalidate(filePath: url.path)
        }
        try setExactEXIFOrientation(fileURL: url, source: source, uti: uti, orientation: orientation)
    }

    private static func rotateOrientation90Clockwise(_ orientation: Int) -> Int {
        switch orientation {
        case 1: return 6
        case 6: return 3
        case 3: return 8
        case 8: return 1
        case 2: return 7
        case 7: return 4
        case 4: return 5
        case 5: return 2
        default: return 6
        }
    }

    private static func setExactEXIFOrientation(
        fileURL: URL,
        source: CGImageSource,
        uti: CFString,
        orientation: Int
    ) throws {
        let dirURL = fileURL.deletingLastPathComponent()
        let tmpURL = dirURL.appendingPathComponent(".verso-rot-\(UUID().uuidString).\(fileURL.pathExtension)")
        defer { try? FileManager.default.removeItem(at: tmpURL) }

        guard let destination = CGImageDestinationCreateWithURL(tmpURL as CFURL, uti, 1, nil) else {
            throw MetadataWriteError.imageIOFailed("Could not create destination for \(fileURL.lastPathComponent)")
        }

        let options: [CFString: Any] = [
            kCGImageDestinationOrientation: orientation,
        ]
        var cfError: Unmanaged<CFError>?
        guard CGImageDestinationCopyImageSource(destination, source, options as CFDictionary, &cfError) else {
            let desc = cfError?.takeRetainedValue().localizedDescription ?? "Lossless orientation copy failed"
            throw MetadataWriteError.imageIOFailed(desc)
        }
        _ = try FileManager.default.replaceItemAt(fileURL, withItemAt: tmpURL)
    }

    private static func buildMWGRegionsTag(_ regions: [FaceRegion]) -> CGImageMetadataTag? {
        let mwgNS = "http://www.metadataworkinggroup.com/schemas/regions/" as CFString
        let mwgPrefix = "mwg-rs" as CFString
        let areaNS = "http://ns.adobe.com/xmp/sType/Area#" as CFString
        let areaPrefix = "stArea" as CFString

        var regionTags: [CGImageMetadataTag] = []
        for region in regions {
            guard let xTag = CGImageMetadataTagCreate(areaNS, areaPrefix, "x" as CFString, .string, String(format: "%.5f", region.x) as CFString),
                  let yTag = CGImageMetadataTagCreate(areaNS, areaPrefix, "y" as CFString, .string, String(format: "%.5f", region.y) as CFString),
                  let wTag = CGImageMetadataTagCreate(areaNS, areaPrefix, "w" as CFString, .string, String(format: "%.5f", region.width) as CFString),
                  let hTag = CGImageMetadataTagCreate(areaNS, areaPrefix, "h" as CFString, .string, String(format: "%.5f", region.height) as CFString),
                  let unitTag = CGImageMetadataTagCreate(areaNS, areaPrefix, "unit" as CFString, .string, "normalized" as CFString) else {
                continue
            }
            let areaDict: [CFString: CGImageMetadataTag] = [
                "stArea:x" as CFString: xTag,
                "stArea:y" as CFString: yTag,
                "stArea:w" as CFString: wTag,
                "stArea:h" as CFString: hTag,
                "stArea:unit" as CFString: unitTag,
            ]
            guard let areaTag = CGImageMetadataTagCreate(mwgNS, mwgPrefix, "Area" as CFString, .structure, areaDict as CFDictionary),
                  let typeTag = CGImageMetadataTagCreate(mwgNS, mwgPrefix, "Type" as CFString, .string, "Face" as CFString) else {
                continue
            }
            var regionDict: [CFString: CGImageMetadataTag] = [
                "mwg-rs:Area" as CFString: areaTag,
                "mwg-rs:Type" as CFString: typeTag,
            ]
            let trimmedName = region.name.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmedName.isEmpty,
               let nameTag = CGImageMetadataTagCreate(mwgNS, mwgPrefix, "Name" as CFString, .string, trimmedName as CFString) {
                regionDict["mwg-rs:Name" as CFString] = nameTag
            }
            if let itemTag = CGImageMetadataTagCreate(mwgNS, mwgPrefix, "" as CFString, .structure, regionDict as CFDictionary) {
                regionTags.append(itemTag)
            }
        }

        guard !regionTags.isEmpty,
              let listTag = CGImageMetadataTagCreate(mwgNS, mwgPrefix, "RegionList" as CFString, .arrayOrdered, regionTags as CFArray) else {
            return nil
        }
        let rootDict: [CFString: CGImageMetadataTag] = [
            "mwg-rs:RegionList" as CFString: listTag,
        ]
        return CGImageMetadataTagCreate(mwgNS, mwgPrefix, "Regions" as CFString, .structure, rootDict as CFDictionary)
    }

    private static func exifToXMPDate(_ exifDate: String) -> String {
        let parts = exifDate.split(separator: " ", maxSplits: 1)
        let datePart = parts.first.map { String($0).replacingOccurrences(of: ":", with: "-") } ?? exifDate
        if parts.count == 2 {
            return "\(datePart)T\(parts[1])"
        }
        return "\(datePart)T12:00:00"
    }

    /// Formats decimal degrees into XMP/EXIF `DD,MM.mmmmN` string accepted by Apple ImageIO.
    private static func formatEXIFGPS(_ absDegrees: Double, positive: Bool, posRef: String, negRef: String) -> String {
        let deg = Int(absDegrees)
        let minutes = (absDegrees - Double(deg)) * 60.0
        let ref = positive ? posRef : negRef
        return String(format: "%d,%.6f%@", deg, minutes, ref)
    }

    // MARK: - ExifTool Writer (EXIF + IPTC + XMP across JPEG, PNG, TIFF, HEIC, MP4, MOV)

    private static func applyWithExifTool(
        exifToolPath: String,
        patch: MediaMetadataPatch,
        filePaths: [String]
    ) throws {
        guard !filePaths.isEmpty else { return }
        var args: [String] = ["-overwrite_original", "-charset", "utf8"]

        if let exifDate = patch.exifDateString, !exifDate.isEmpty {
            args.append("-EXIF:DateTimeOriginal=\(exifDate)")
            args.append("-XMP-photoshop:DateCreated=\(exifDate)")
        }
        if let iptcDate = patch.iptcDateString, !iptcDate.isEmpty {
            args.append("-IPTC:DateCreated=\(iptcDate)")
        }
        if let gps = patch.gps {
            args.append("-GPSLatitude=\(abs(gps.latitude))")
            args.append("-GPSLatitudeRef=\(gps.latitude < 0 ? "South" : "North")")
            args.append("-GPSLongitude=\(abs(gps.longitude))")
            args.append("-GPSLongitudeRef=\(gps.longitude < 0 ? "West" : "East")")
        }
        if let city = patch.city {
            args.append("-IPTC:City=\(city)")
            args.append("-XMP-photoshop:City=\(city)")
        }
        if let state = patch.state {
            args.append("-IPTC:Province-State=\(state)")
            args.append("-XMP-photoshop:State=\(state)")
        }
        if let country = patch.country {
            args.append("-IPTC:Country-PrimaryLocationName=\(country)")
            args.append("-XMP-photoshop:Country=\(country)")
        }
        if let sublocation = patch.sublocation {
            args.append("-IPTC:Sub-location=\(sublocation)")
            args.append("-XMP-iptcCore:Location=\(sublocation)")
        }
        if let caption = patch.caption {
            args.append("-IPTC:Caption-Abstract=\(caption)")
            args.append("-XMP-dc:Description=\(caption)")
        }
        if let people = patch.people {
            args.append("-XMP-iptcExt:PersonInImage=")
            args.append("-IPTC:Keywords=")
            for person in people where !person.trimmingCharacters(in: .whitespaces).isEmpty {
                args.append("-XMP-iptcExt:PersonInImage+=\(person)")
                args.append("-IPTC:Keywords+=\(person)")
            }
        }

        args.append(contentsOf: filePaths)

        let process = Process()
        process.executableURL = URL(fileURLWithPath: exifToolPath)
        process.arguments = args
        let stderrPipe = Pipe()
        process.standardError = stderrPipe
        process.standardOutput = Pipe()
        try process.run()
        process.waitUntilExit()

        if process.terminationStatus != 0 {
            let errData = stderrPipe.fileHandleForReading.readDataToEndOfFile()
            let errText = String(decoding: errData, as: UTF8.self)
            throw MetadataWriteError.exifToolFailed(errText.isEmpty ? "Exit status \(process.terminationStatus)" : errText)
        }
    }
}
