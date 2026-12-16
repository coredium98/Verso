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
        gps: GPSCoordinate? = nil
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
    }
}

/// Extension hook for Phase 2 metadata writing (EXIF capture date, GPS coordinates, IPTC caption).
public struct MediaMetadataPatch: Codable, Sendable, Equatable {
    public var captureDateISO8601: String?
    public var gps: GPSCoordinate?

    public init(captureDateISO8601: String? = nil, gps: GPSCoordinate? = nil) {
        self.captureDateISO8601 = captureDateISO8601
        self.gps = gps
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
            gps: gpsCoord
        )
    }
}
