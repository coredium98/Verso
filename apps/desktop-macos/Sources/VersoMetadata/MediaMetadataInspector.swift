import Foundation
import ImageIO
import VersoCore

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
public struct FaceRegion: Codable, Sendable, Equatable {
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
    public var people: [String]
    public var faceRegions: [FaceRegion]
    public var relativeFolder: String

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
        people: [String] = [],
        faceRegions: [FaceRegion] = [],
        relativeFolder: String = ""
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
        self.people = people
        self.faceRegions = faceRegions
        self.relativeFolder = relativeFolder
    }
}

/// Structured metadata patch for writing capture date, GPS, IPTC location, people, face regions, and caption.
public struct MediaMetadataPatch: Codable, Sendable, Equatable {
    public var exifDateString: String?
    public var iptcDateString: String?
    public var gps: GPSCoordinate?
    public var city: String?
    public var state: String?
    public var country: String?
    public var sublocation: String?
    public var caption: String?
    public var people: [String]?
    public var faceRegions: [FaceRegion]?

    public init(
        exifDateString: String? = nil,
        iptcDateString: String? = nil,
        gps: GPSCoordinate? = nil,
        city: String? = nil,
        state: String? = nil,
        country: String? = nil,
        sublocation: String? = nil,
        caption: String? = nil,
        people: [String]? = nil,
        faceRegions: [FaceRegion]? = nil
    ) {
        self.exifDateString = exifDateString
        self.iptcDateString = iptcDateString
        self.gps = gps
        self.city = city
        self.state = state
        self.country = country
        self.sublocation = sublocation
        self.caption = caption
        self.people = people
        self.faceRegions = faceRegions
    }
}

public enum MediaMetadataInspector {
    /// Reads EXIF, TIFF, GPS, and dimension metadata natively via Apple ImageIO without loading full bitmap pixels into RAM.
    public static func inspect(filePath: String) -> MediaMetadataSummary? {
        let url = URL(fileURLWithPath: filePath)
        guard FileManager.default.fileExists(atPath: url.path) else {
            return nil
        }

        let filename = url.lastPathComponent
        let kind = MediaKind.classify(filename: filename)
        let attrs = try? FileManager.default.attributesOfItem(atPath: url.path)
        let fileSize = (attrs?[.size] as? NSNumber)?.int64Value ?? 0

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
        var people: [String] = []
        var faceRegions: [FaceRegion] = []

        if kind == .photo,
           let source = CGImageSourceCreateWithURL(url as CFURL, nil),
           let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] {
            width = props[kCGImagePropertyPixelWidth] as? Int
            height = props[kCGImagePropertyPixelHeight] as? Int

            if let exif = props[kCGImagePropertyExifDictionary] as? [CFString: Any] {
                captureDate = exif[kCGImagePropertyExifDateTimeOriginal] as? String
                    ?? exif[kCGImagePropertyExifDateTimeDigitized] as? String
            }

            if let tiff = props[kCGImagePropertyTIFFDictionary] as? [CFString: Any] {
                if captureDate == nil {
                    captureDate = tiff[kCGImagePropertyTIFFDateTime] as? String
                }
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
                if let kw = iptc[kCGImagePropertyIPTCKeywords] as? [String] {
                    people = kw
                } else if let single = iptc[kCGImagePropertyIPTCKeywords] as? String, !single.isEmpty {
                    people = [single]
                }
            }

            // Fallback to XMP metadata tree when written via CGImageMetadata / ExifTool XMP tags.
            if let xmpMeta = CGImageSourceCopyMetadataAtIndex(source, 0, nil) {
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
                if people.isEmpty,
                   let tag = CGImageMetadataCopyTagWithPath(xmpMeta, nil, "dc:subject" as CFString),
                   let rawVal = CGImageMetadataTagCopyValue(tag) as? [CGImageMetadataTag] {
                    people = rawVal.compactMap { CGImageMetadataTagCopyValue($0) as? String }
                }

                faceRegions = Self.readMWGFaceRegions(from: xmpMeta)
            }
        }

        return MediaMetadataSummary(
            filePath: url.path,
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
            people: people,
            faceRegions: faceRegions
        )
    }

    private static func readMWGFaceRegions(from meta: CGImageMetadata) -> [FaceRegion] {
        var regions: [FaceRegion] = []
        for idx in 0..<64 {
            let base = "mwg-rs:Regions.mwg-rs:RegionList[\(idx)]"
            let xStr = CGImageMetadataCopyStringValueWithPath(meta, nil, "\(base).mwg-rs:Area.stArea:x" as CFString) as String?
            let yStr = CGImageMetadataCopyStringValueWithPath(meta, nil, "\(base).mwg-rs:Area.stArea:y" as CFString) as String?
            let wStr = CGImageMetadataCopyStringValueWithPath(meta, nil, "\(base).mwg-rs:Area.stArea:w" as CFString) as String?
            let hStr = CGImageMetadataCopyStringValueWithPath(meta, nil, "\(base).mwg-rs:Area.stArea:h" as CFString) as String?

            guard let xs = xStr, let ys = yStr, let ws = wStr, let hs = hStr,
                  let x = Double(xs), let y = Double(ys), let w = Double(ws), let h = Double(hs) else {
                break
            }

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
