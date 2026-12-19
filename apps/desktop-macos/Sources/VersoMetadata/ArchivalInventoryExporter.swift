import Foundation
import VersoCore

public struct ArchivalInventoryResultDTO: Codable, Sendable, Equatable {
    public let csvPath: String?
    public let jsonPath: String?
    public let photoCount: Int
    public let cancelled: Bool

    public init(csvPath: String?, jsonPath: String?, photoCount: Int, cancelled: Bool) {
        self.csvPath = csvPath
        self.jsonPath = jsonPath
        self.photoCount = photoCount
        self.cancelled = cancelled
    }
}

public struct ArchivalInventorySnapshotDTO: Codable, Sendable, Equatable {
    public let schemaVersion: Int
    public let exportedAtISO: String
    public let photoCount: Int
    public let items: [MediaMetadataSummary]

    public init(
        schemaVersion: Int = 1,
        exportedAtISO: String,
        photoCount: Int,
        items: [MediaMetadataSummary]
    ) {
        self.schemaVersion = schemaVersion
        self.exportedAtISO = exportedAtISO
        self.photoCount = photoCount
        self.items = items
    }
}

/// Pure local archival inventory exporter producing an Excel-compatible UTF-8 BOM CSV
/// (`Verso-Inventory.csv`) and a lossless JSON backup (`Verso-Inventory.json`) without modifying any source media.
public enum ArchivalInventoryExporter {
    public static func escapeCSVField(_ value: String) -> String {
        let needsQuotes = value.contains(",") || value.contains("\"") || value.contains("\n") || value.contains("\r")
        if !needsQuotes {
            return value
        }
        let escaped = value.replacingOccurrences(of: "\"", with: "\"\"")
        return "\"\(escaped)\""
    }

    public static func export(
        items: [MediaMetadataSummary],
        toDirectory directoryURL: URL
    ) throws -> ArchivalInventoryResultDTO {
        try FileManager.default.createDirectory(at: directoryURL, withIntermediateDirectories: true)

        let sorted = items.sorted {
            if $0.relativeFolder != $1.relativeFolder {
                return $0.relativeFolder.localizedStandardCompare($1.relativeFolder) == .orderedAscending
            }
            return $0.filename.localizedStandardCompare($1.filename) == .orderedAscending
        }

        let header = [
            "RelativeFolder",
            "Filename",
            "FilePath",
            "MediaKind",
            "CaptureDate",
            "City",
            "State",
            "Country",
            "Sublocation",
            "Latitude",
            "Longitude",
            "People",
            "Caption",
            "PixelWidth",
            "PixelHeight",
            "FileSizeBytes",
        ].joined(separator: ",")

        var lines: [String] = [header]
        lines.reserveCapacity(sorted.count + 1)

        for item in sorted {
            let lat = item.gps.map { String(format: "%.6f", $0.latitude) } ?? ""
            let lon = item.gps.map { String(format: "%.6f", $0.longitude) } ?? ""
            let peopleJoined = item.people.joined(separator: "; ")
            let pw = item.pixelWidth.map(String.init) ?? ""
            let ph = item.pixelHeight.map(String.init) ?? ""
            let sizeStr = String(item.fileSizeBytes)
            let fields: [String] = [
                item.relativeFolder,
                item.filename,
                item.filePath,
                item.mediaKind.rawValue,
                item.captureDateRaw ?? "",
                item.city ?? "",
                item.state ?? "",
                item.country ?? "",
                item.sublocation ?? "",
                lat,
                lon,
                peopleJoined,
                item.caption ?? "",
                pw,
                ph,
                sizeStr,
            ]
            let row = fields.map(escapeCSVField).joined(separator: ",")
            lines.append(row)
        }

        // Prefix with UTF-8 BOM (\u{FEFF}) so Excel opens French accents reliably without mojibake
        let csvContent = "\u{FEFF}" + lines.joined(separator: "\r\n") + "\r\n"
        let csvURL = directoryURL.appendingPathComponent("Verso-Inventory.csv")
        try Data(csvContent.utf8).write(to: csvURL, options: .atomic)

        let isoFormatter = ISO8601DateFormatter()
        isoFormatter.formatOptions = [.withInternetDateTime]
        let snapshot = ArchivalInventorySnapshotDTO(
            schemaVersion: 1,
            exportedAtISO: isoFormatter.string(from: Date()),
            photoCount: sorted.count,
            items: sorted
        )

        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        let jsonData = try encoder.encode(snapshot)
        let jsonURL = directoryURL.appendingPathComponent("Verso-Inventory.json")
        try jsonData.write(to: jsonURL, options: .atomic)

        return ArchivalInventoryResultDTO(
            csvPath: csvURL.path,
            jsonPath: jsonURL.path,
            photoCount: sorted.count,
            cancelled: false
        )
    }
}
