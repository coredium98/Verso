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
        people: [String] = []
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
    }
}

/// Structured metadata patch for writing capture date, GPS, IPTC location, people, and caption.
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

    public init(
        exifDateString: String? = nil,
        iptcDateString: String? = nil,
        gps: GPSCoordinate? = nil,
        city: String? = nil,
        state: String? = nil,
        country: String? = nil,
        sublocation: String? = nil,
        caption: String? = nil,
        people: [String]? = nil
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
            people: people
        )
    }
}
