import CoreGraphics
import Foundation
import ImageIO
import Testing
import UniformTypeIdentifiers
import VersoCore
import VersoMetadata

@Suite("ArchivalInventoryExporter UTF-8 BOM CSV & Lossless JSON Tests")
struct ArchivalInventoryExporterTests {
    @Test("Exports accented metadata to Excel UTF-8 BOM CSV and lossless JSON snapshot")
    func exportsUtf8BomCsvAndJsonSnapshot() throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("verso-inventory-test-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let items: [MediaMetadataSummary] = [
            MediaMetadataSummary(
                filePath: tempDir.appendingPathComponent("1985/photo_01.tif").path,
                filename: "photo_01.tif",
                mediaKind: .photo,
                fileSizeBytes: 42_000,
                pixelWidth: 4000,
                pixelHeight: 3000,
                captureDateRaw: "1985:07:14 12:00:00",
                gps: GPSCoordinate(latitude: 45.501689, longitude: -73.567256),
                city: "Montréal",
                state: "Québec",
                country: "Canada",
                sublocation: "Parc du Mont-Royal",
                caption: "Été en famille, \"souvenir\" précieux",
                people: ["Jeanne", "Paul"],
                faceRegions: [
                    FaceRegion(id: "f1", name: "Jeanne", x: 0.3, y: 0.25, width: 0.14, height: 0.18, source: "manual")
                ],
                relativeFolder: "1980s/1985 - Été",
                modifiedAtUnixMs: 1_700_000_000_000,
                isCloudEvicted: false,
                metadataLoaded: true
            ),
            MediaMetadataSummary(
                filePath: tempDir.appendingPathComponent("1972/photo_02.jpg").path,
                filename: "photo_02.jpg",
                mediaKind: .photo,
                fileSizeBytes: 18_500,
                pixelWidth: 2048,
                pixelHeight: 1536,
                captureDateRaw: "1972:08:02 10:00:00",
                city: "Québec",
                country: "Canada",
                people: ["Paul"],
                relativeFolder: "1970s",
                modifiedAtUnixMs: 1_700_000_000_000,
                isCloudEvicted: false,
                metadataLoaded: true
            ),
        ]

        let outDir = tempDir.appendingPathComponent("Backup", isDirectory: true)
        let res = try ArchivalInventoryExporter.export(items: items, toDirectory: outDir)
        #expect(res.cancelled == false)
        #expect(res.photoCount == 2)
        #expect(res.csvPath != nil)
        #expect(res.jsonPath != nil)

        let csvData = try Data(contentsOf: URL(fileURLWithPath: res.csvPath!))
        // Verify UTF-8 BOM (EF BB BF) for Excel accent preservation
        #expect(csvData.prefix(3) == Data([0xEF, 0xBB, 0xBF]))
        let csvText = String(decoding: csvData, as: UTF8.self)
        #expect(csvText.contains("Montréal"))
        #expect(csvText.contains("\"Été en famille, \"\"souvenir\"\" précieux\""))
        #expect(csvText.contains("Jeanne; Paul"))

        let jsonData = try Data(contentsOf: URL(fileURLWithPath: res.jsonPath!))
        let decoded = try JSONDecoder().decode(ArchivalInventorySnapshotDTO.self, from: jsonData)
        #expect(decoded.schemaVersion == 1)
        #expect(decoded.photoCount == 2)
        #expect(decoded.items.count == 2)
        #expect(decoded.items[1].faceRegions.first?.name == "Jeanne")
    }
}
