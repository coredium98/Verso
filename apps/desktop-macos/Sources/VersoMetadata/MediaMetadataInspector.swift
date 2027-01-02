import Foundation
import ImageIO

public struct GPSCoordinate: Codable, Sendable, Equatable {
    public var latitude: Double
    public var longitude: Double
    public var altitude: Double?

    public init(latitude: Double, longitude: Double, altitude: Double? = nil) {
        self.latitude = latitude
        self.longitude = longitude
        self.altitude = altitude
    }
}

/// Normalized face region following the Metadata Working Group (MWG-RS) standard:
/// `(x, y)` is the center of the face in `[0, 1]` from top-left, `(width, height)` is the box size in `[0, 1]`.
public struct FaceRegion: Identifiable, Codable, Sendable, Equatable {
    public var id: String
    public var name: String
    public var x: Double
    public var y: Double
    public var width: Double
    public var height: Double
    public var source: String

    public init(
        id: String = UUID().uuidString,
        name: String = "",
        x: Double,
        y: Double,
        width: Double,
        height: Double,
        source: String = "xmp"
    ) {
        self.id = id
        self.name = name
        self.x = x
        self.y = y
        self.width = width
        self.height = height
        self.source = source
    }
}

public struct MediaMetadataSummary: Codable, Sendable, Equatable {
    public var filePath: String
    public var filename: String
    public var mediaKind: MediaKind
    public var fileSizeBytes: Int64
    public var pixelWidth: Int?
    public var pixelHeight: Int?
    public var captureDateRaw: String?
    public var cameraMake: String?
    public var cameraModel: String?
    public var gps: GPSCoordinate?
    public var city: String?
    public var state: String?
    public var country: String?
    public var sublocation: String?
    public var caption: String?
    /// From 1 to 5 stars.
    public var rating: Int?
    public var people: [String]
    public var faceRegions: [FaceRegion]
    public var relativeFolder: String
    public var modifiedAtUnixMs: Int64
    public var isCloudEvicted: Bool
    public var metadataLoaded: Bool

    public init(
        filePath: String,
        filename: String,
        mediaKind: MediaKind,
        fileSizeBytes: Int64,
        pixelWidth: Int? = nil,
        pixelHeight: Int? = nil,
        captureDateRaw: String? = nil,
        cameraMake: String? = nil,
        cameraModel: String? = nil,
        gps: GPSCoordinate? = nil,
        city: String? = nil,
        state: String? = nil,
        country: String? = nil,
        sublocation: String? = nil,
        caption: String? = nil,
        rating: Int? = nil,
        people: [String] = [],
        faceRegions: [FaceRegion] = [],
        relativeFolder: String = "",
        modifiedAtUnixMs: Int64 = 0,
        isCloudEvicted: Bool = false,
        metadataLoaded: Bool = true
    ) {
        self.filePath = filePath
        self.filename = filename
        self.mediaKind = mediaKind
        self.fileSizeBytes = fileSizeBytes
        self.pixelWidth = pixelWidth
        self.pixelHeight = pixelHeight
        self.captureDateRaw = captureDateRaw
        self.cameraMake = cameraMake
        self.cameraModel = cameraModel
        self.gps = gps
        self.city = city
        self.state = state
        self.country = country
        self.sublocation = sublocation
        self.caption = caption
        self.rating = rating
        self.people = people
        self.faceRegions = faceRegions
        self.relativeFolder = relativeFolder
        self.modifiedAtUnixMs = modifiedAtUnixMs
        self.isCloudEvicted = isCloudEvicted
        self.metadataLoaded = metadataLoaded
    }
}

/// Structured metadata patch for writing capture date, GPS, IPTC location, people, face regions, and caption.
/// Someone was taken for someone else.
public struct PersonChange: Codable, Sendable, Equatable {
    public let from: String
    public let to: String

    public init(from: String, to: String) {
        self.from = from
        self.to = to
    }
}

public struct MediaMetadataPatch: Codable, Sendable, Equatable {
    public var exifDateString: String?
    /// A date and a place the way a person writes them. The core reads them.
    public var dateText: String?
    public var placeText: String?
    public var gps: GPSCoordinate?
    public var city: String?
    public var state: String?
    public var country: String?
    public var sublocation: String?
    public var caption: String?
    /// Texts to keep after the caption, except those that it already has.
    public var addedCaptions: [String]?
    /// From 1 to 5 stars. 0 removes them.
    public var rating: Int?
    /// Gives or takes away the heart. The core gives back the stars that the photo had before.
    public var favorite: Bool?
    public var people: [String]?
    /// People to name with the ones that the photo already has.
    public var addedPeople: [String]?
    /// Gives another name to someone, in the list and under the faces.
    public var personChange: PersonChange?
    public var faceRegions: [FaceRegion]?
    /// Faces to merge with the ones already stored in the photo.
    public var addedFaceRegions: [FaceRegion]?

    public init(
        exifDateString: String? = nil,
        dateText: String? = nil,
        placeText: String? = nil,
        gps: GPSCoordinate? = nil,
        city: String? = nil,
        state: String? = nil,
        country: String? = nil,
        sublocation: String? = nil,
        caption: String? = nil,
        addedCaptions: [String]? = nil,
        rating: Int? = nil,
        favorite: Bool? = nil,
        people: [String]? = nil,
        addedPeople: [String]? = nil,
        personChange: PersonChange? = nil,
        faceRegions: [FaceRegion]? = nil,
        addedFaceRegions: [FaceRegion]? = nil
    ) {
        self.exifDateString = exifDateString
        self.dateText = dateText
        self.placeText = placeText
        self.gps = gps
        self.city = city
        self.state = state
        self.country = country
        self.sublocation = sublocation
        self.caption = caption
        self.addedCaptions = addedCaptions
        self.rating = rating
        self.favorite = favorite
        self.people = people
        self.addedPeople = addedPeople
        self.personChange = personChange
        self.faceRegions = faceRegions
        self.addedFaceRegions = addedFaceRegions
    }
}

public enum MediaMetadataInspector {
    public struct ResolvedFileState: Sendable {
        public let url: URL
        public let canonicalPath: String
        public let displayFilename: String
        public let fileSizeBytes: Int64
        public let modifiedAtUnixMs: Int64
        public let isCloudEvicted: Bool
    }

    /// Extracts the real filename from a legacy iCloud placeholder `.filename.ext.icloud` if applicable.
    public static func extractICloudStubRealName(_ filename: String) -> String? {
        guard filename.hasPrefix("."),
              filename.lowercased().hasSuffix(".icloud"),
              filename.count > 8 else {
            return nil
        }
        let stripped = String(filename.dropFirst().dropLast(".icloud".count))
        return stripped.isEmpty ? nil : stripped
    }

    /// Resolves file attributes and iCloud/FileProvider eviction status using lightweight metadata syscalls without reading file contents.
    public static func resolveFileURLAndCloudState(rawPath: String) -> ResolvedFileState {
        // Not standardized: the core only knows the photo by the path it gave.
        let rawURL = URL(fileURLWithPath: rawPath)
        let rawName = rawURL.lastPathComponent
        let keys: Set<URLResourceKey> = [
            .isRegularFileKey,
            .fileSizeKey,
            .totalFileSizeKey,
            .contentModificationDateKey,
            .isUbiquitousItemKey,
            .ubiquitousItemDownloadingStatusKey,
        ]
        let vals = try? rawURL.resourceValues(forKeys: keys)
        let mtimeMs: Int64
        if let modDate = vals?.contentModificationDate {
            mtimeMs = Int64(modDate.timeIntervalSince1970 * 1000.0)
        } else {
            mtimeMs = 0
        }
        let size = Int64(vals?.totalFileSize ?? vals?.fileSize ?? 0)

        if let stubRealName = extractICloudStubRealName(rawName) {
            let logicalURL = rawURL.deletingLastPathComponent().appendingPathComponent(stubRealName)
            return ResolvedFileState(
                url: rawURL,
                canonicalPath: logicalURL.path,
                displayFilename: stubRealName,
                fileSizeBytes: size,
                modifiedAtUnixMs: mtimeMs,
                isCloudEvicted: true
            )
        }

        let isUbiquitous = vals?.isUbiquitousItem ?? false
        let dlStatus = vals?.ubiquitousItemDownloadingStatus
        let evicted = isUbiquitous && dlStatus != nil && dlStatus != .current

        return ResolvedFileState(
            url: rawURL,
            canonicalPath: rawURL.path,
            displayFilename: rawName,
            fileSizeBytes: size,
            modifiedAtUnixMs: mtimeMs,
            isCloudEvicted: evicted
        )
    }

    /// Describes a file without opening it. `metadataLoaded` stays `false` when it has more to say.
    public static func fastSummary(
        fileURL: URL,
        relativeFolder: String = ""
    ) -> MediaMetadataSummary? {
        let state = resolveFileURLAndCloudState(rawPath: fileURL.path)
        let kind = MediaKind.classify(filename: state.displayFilename)
        guard kind == .photo || kind == .video else { return nil }

        if state.isCloudEvicted {
            return MediaMetadataSummary(
                filePath: state.canonicalPath,
                filename: state.displayFilename,
                mediaKind: kind,
                fileSizeBytes: state.fileSizeBytes,
                relativeFolder: relativeFolder,
                modifiedAtUnixMs: state.modifiedAtUnixMs,
                isCloudEvicted: true,
                metadataLoaded: true
            )
        }

        return MediaMetadataSummary(
            filePath: state.canonicalPath,
            filename: state.displayFilename,
            mediaKind: kind,
            fileSizeBytes: state.fileSizeBytes,
            relativeFolder: relativeFolder,
            modifiedAtUnixMs: state.modifiedAtUnixMs,
            isCloudEvicted: false,
            metadataLoaded: false
        )
    }

    /// Reads EXIF, TIFF, GPS, and dimension metadata natively via Apple ImageIO without loading full bitmap pixels into RAM.
    /// Skips iCloud-evicted files unless `allowCloudDownload` is explicitly true. `MetadataReader` remembers the results.
    public static func inspect(
        filePath: String,
        relativeFolder: String = "",
        allowCloudDownload: Bool = false
    ) -> MediaMetadataSummary? {
        let fileState = resolveFileURLAndCloudState(rawPath: filePath)
        guard FileManager.default.fileExists(atPath: fileState.url.path) else {
            return nil
        }

        let filename = fileState.displayFilename
        let kind = MediaKind.classify(filename: filename)
        let fileSize = fileState.fileSizeBytes

        if fileState.isCloudEvicted && !allowCloudDownload {
            return MediaMetadataSummary(
                filePath: fileState.canonicalPath,
                filename: filename,
                mediaKind: kind,
                fileSizeBytes: fileSize,
                relativeFolder: relativeFolder,
                modifiedAtUnixMs: fileState.modifiedAtUnixMs,
                isCloudEvicted: true,
                metadataLoaded: true
            )
        }

        var width: Int?
        var height: Int?
        var captureDate: String?
        var make: String?
        var model: String?
        var gpsCoord: GPSCoordinate?
        var city: String?
        var state: String?
        var country: String?
        var sublocation: String?
        var caption: String?
        var rating: Int?
        var people: [String] = []
        var faceRegions: [FaceRegion] = []

        let url = fileState.url
        if kind == .photo,
           let source = CGImageSourceCreateWithURL(url as CFURL, nil),
           let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] {
            width = props[kCGImagePropertyPixelWidth] as? Int
            height = props[kCGImagePropertyPixelHeight] as? Int

            if let exif = props[kCGImagePropertyExifDictionary] as? [CFString: Any] {
                // The other dates say when a print was scanned, or when a program saved the file.
                captureDate = Self.written(exif[kCGImagePropertyExifDateTimeOriginal] as? String)
            }

            if let tiff = props[kCGImagePropertyTIFFDictionary] as? [CFString: Any] {
                make = tiff[kCGImagePropertyTIFFMake] as? String
                model = tiff[kCGImagePropertyTIFFModel] as? String
            }

            if let gps = props[kCGImagePropertyGPSDictionary] as? [CFString: Any],
               let rawLat = gps[kCGImagePropertyGPSLatitude] as? Double,
               let rawLon = gps[kCGImagePropertyGPSLongitude] as? Double {
                let latRef = (gps[kCGImagePropertyGPSLatitudeRef] as? String)?.uppercased() ?? "N"
                let lonRef = (gps[kCGImagePropertyGPSLongitudeRef] as? String)?.uppercased() ?? "E"
                let signedLat = latRef == "S" ? -abs(rawLat) : abs(rawLat)
                let signedLon = lonRef == "W" ? -abs(rawLon) : abs(rawLon)
                let altitude = gps[kCGImagePropertyGPSAltitude] as? Double
                gpsCoord = GPSCoordinate(latitude: signedLat, longitude: signedLon, altitude: altitude)
            }

            if let iptc = props[kCGImagePropertyIPTCDictionary] as? [CFString: Any] {
                city = iptc[kCGImagePropertyIPTCCity] as? String
                state = iptc[kCGImagePropertyIPTCProvinceState] as? String
                country = iptc[kCGImagePropertyIPTCCountryPrimaryLocationName] as? String
                sublocation = iptc[kCGImagePropertyIPTCSubLocation] as? String
                caption = iptc[kCGImagePropertyIPTCCaptionAbstract] as? String
            }

            // Fallback to XMP metadata tree when written via CGImageMetadata / ExifTool XMP tags.
            if let xmpMeta = CGImageSourceCopyMetadataAtIndex(source, 0, nil) {
                for path in ["exif:DateTimeOriginal", "photoshop:DateCreated"] where captureDate == nil {
                    captureDate = Self.written(
                        CGImageMetadataCopyStringValueWithPath(xmpMeta, nil, path as CFString) as String?
                    )
                }
                if city == nil {
                    city = CGImageMetadataCopyStringValueWithPath(xmpMeta, nil, "photoshop:City" as CFString) as String?
                }
                if state == nil {
                    state = CGImageMetadataCopyStringValueWithPath(xmpMeta, nil, "photoshop:State" as CFString) as String?
                }
                if country == nil {
                    country = CGImageMetadataCopyStringValueWithPath(xmpMeta, nil, "photoshop:Country" as CFString) as String?
                }
                if sublocation == nil {
                    sublocation = CGImageMetadataCopyStringValueWithPath(xmpMeta, nil, "Iptc4xmpCore:Location" as CFString) as String?
                }
                if caption == nil {
                    caption = CGImageMetadataCopyStringValueWithPath(xmpMeta, nil, "dc:description[1]" as CFString) as String?
                        ?? CGImageMetadataCopyStringValueWithPath(xmpMeta, nil, "dc:description" as CFString) as String?
                }
                let stars = CGImageMetadataCopyStringValueWithPath(xmpMeta, nil, "xmp:Rating" as CFString) as String?
                rating = Self.stars(stars.flatMap(Double.init))
                // Ordinary keywords are not people.
                people = Self.readTextList(from: xmpMeta, path: "Iptc4xmpExt:PersonInImage")

                faceRegions = Self.readMWGFaceRegions(from: xmpMeta)
            }
        }

        return MediaMetadataSummary(
            filePath: fileState.canonicalPath,
            filename: filename,
            mediaKind: kind,
            fileSizeBytes: fileSize,
            pixelWidth: width,
            pixelHeight: height,
            captureDateRaw: captureDate,
            cameraMake: make,
            cameraModel: model,
            gps: gpsCoord,
            city: city,
            state: state,
            country: country,
            sublocation: sublocation,
            caption: caption,
            rating: rating,
            people: people,
            faceRegions: faceRegions,
            relativeFolder: relativeFolder,
            modifiedAtUnixMs: fileState.modifiedAtUnixMs,
            isCloudEvicted: false,
            metadataLoaded: true
        )
    }

    /// The date the way EXIF writes it, which XMP writes "1974-07-12T21:30:00-04:00". Some cameras and
    /// scanners write zeros or spaces when they do not know it.
    private static func written(_ date: String?) -> String? {
        guard let date, date.contains(where: { ("1"..."9").contains($0) }) else { return nil }
        guard date.contains("-") else { return date }
        let parts = date.split(separator: "T", maxSplits: 1)
        let day = parts[0].replacingOccurrences(of: "-", with: ":")
        return parts.count == 1 ? day : "\(day) \(parts[1].prefix(8))"
    }

    /// -1 stands for a rejected photo, and 0 for one without stars.
    private static func stars(_ rating: Double?) -> Int? {
        guard let rating, (1...5).contains(rating.rounded()) else { return nil }
        return Int(rating.rounded())
    }

    private static func readTextList(from meta: CGImageMetadata, path: String) -> [String] {
        guard let tag = CGImageMetadataCopyTagWithPath(meta, nil, path as CFString),
              let values = CGImageMetadataTagCopyValue(tag) as? [CGImageMetadataTag] else {
            return []
        }
        return values.compactMap { CGImageMetadataTagCopyValue($0) as? String }
    }

    private static func readMWGFaceRegions(from meta: CGImageMetadata) -> [FaceRegion] {
        var regions: [FaceRegion] = []
        for idx in 0... {
            let base = "mwg-rs:Regions.mwg-rs:RegionList[\(idx)]"
            let xStr = CGImageMetadataCopyStringValueWithPath(meta, nil, "\(base).mwg-rs:Area.stArea:x" as CFString) as String?
            let yStr = CGImageMetadataCopyStringValueWithPath(meta, nil, "\(base).mwg-rs:Area.stArea:y" as CFString) as String?
            let wStr = CGImageMetadataCopyStringValueWithPath(meta, nil, "\(base).mwg-rs:Area.stArea:w" as CFString) as String?
            let hStr = CGImageMetadataCopyStringValueWithPath(meta, nil, "\(base).mwg-rs:Area.stArea:h" as CFString) as String?

            guard let xs = xStr, let ys = yStr, let ws = wStr, let hs = hStr,
                  let x = Double(xs), let y = Double(ys), let w = Double(ws), let h = Double(hs) else {
                break
            }

            // Regions can also describe pets, focus points or bar codes.
            let type = CGImageMetadataCopyStringValueWithPath(meta, nil, "\(base).mwg-rs:Type" as CFString) as String?
            guard type == nil || type == "Face" else { continue }

            let name = (CGImageMetadataCopyStringValueWithPath(meta, nil, "\(base).mwg-rs:Name" as CFString) as String?) ?? ""
            regions.append(FaceRegion(
                id: "xmp-\(idx + 1)",
                name: name,
                x: x,
                y: y,
                width: w,
                height: h,
                source: "xmp"
            ))
        }
        return regions
    }
}
