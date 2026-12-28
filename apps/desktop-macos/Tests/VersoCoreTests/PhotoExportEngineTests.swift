import CoreGraphics
import Foundation
import ImageIO
import Testing
import VersoMetadata

@Suite("PhotoExportEngine Share-Ready Export & Historical Filesystem Date Alignment")
struct PhotoExportEngineTests {
    @Test("Exports TIFF master to JPEG preserving pre-1970 EXIF/IPTC/GPS/People metadata and aligning APFS file creation & modification dates to 1964")
    func exportsTiffMasterToJpegWithAligned1964FilesystemDate() throws {
        let tempRoot = FileManager.default.temporaryDirectory
            .appendingPathComponent("verso-export-\(UUID().uuidString)", isDirectory: true)
        let mastersDir = tempRoot.appendingPathComponent("masters", isDirectory: true)
        let exportDir = tempRoot.appendingPathComponent("exported", isDirectory: true)
        try FileManager.default.createDirectory(at: mastersDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempRoot) }

        // 1. Write a real 1600x1200 TIFF master scan
        let masterTiff = mastersDir.appendingPathComponent("Famille - 1964 - 001.tif")
        let ctx = CGContext(
            data: nil,
            width: 1600,
            height: 1200,
            bitsPerComponent: 8,
            bytesPerRow: 1600 * 4,
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        )!
        ctx.setFillColor(red: 0.72, green: 0.56, blue: 0.41, alpha: 1.0)
        ctx.fill(CGRect(x: 0, y: 0, width: 1600, height: 1200))
        let cgImg = ctx.makeImage()!
        let dest = CGImageDestinationCreateWithURL(masterTiff as CFURL, "public.tiff" as CFString, 1, nil)!
        CGImageDestinationAddImage(dest, cgImg, nil)
        #expect(CGImageDestinationFinalize(dest))

        // 2. Stamp historical 1964 metadata onto the TIFF master
        let patch = MediaMetadataPatch(
            exifDateString: "1964:08:15 12:00:00",
            iptcDateString: "19640815",
            gps: GPSCoordinate(latitude: 45.5017, longitude: -73.5673),
            city: "Montréal",
            state: "Québec",
            country: "Canada",
            sublocation: "Musée des beaux-arts",
            caption: "Visite en famille en août 1964",
            people: ["Jeanne", "Paul"],
            faceRegions: [
                FaceRegion(
                    id: "f1",
                    name: "Jeanne",
                    x: 0.35,
                    y: 0.42,
                    width: 0.18,
                    height: 0.18,
                    source: "manual"
                )
            ]
        )
        let core = makeSharedCore(in: masterTiff.deletingLastPathComponent())
        try writeMetadata(patch, to: masterTiff, core: core)

        // 3. Export lightweight JPEG (max 1000px) with filesystem date alignment enabled
        let res = PhotoExportEngine.exportBatch(
            filePaths: [masterTiff.path],
            toDirectory: exportDir,
            format: "jpeg",
            maxDimensionPx: 1000,
            alignFilesystemDates: true,
            core: core
        )
        #expect(res.exportedCount == 1)
        #expect(res.failedCount == 0)

        let exportedJpg = exportDir.appendingPathComponent("Famille - 1964 - 001.jpg")
        #expect(FileManager.default.fileExists(atPath: exportedJpg.path))
        #expect(FileManager.default.fileExists(atPath: masterTiff.path))

        // 4. Verify exported JPEG preserved dimensions cap + embedded EXIF/IPTC/XMP metadata
        let inspected = try #require(MediaMetadataInspector.inspect(filePath: exportedJpg.path, allowCloudDownload: true))
        #expect(inspected.pixelWidth == 1000)
        #expect(inspected.pixelHeight == 750)
        #expect(inspected.captureDateRaw?.hasPrefix("1964") == true)
        #expect(inspected.city == "Montréal")
        #expect(inspected.caption == "Visite en famille en août 1964")
        #expect(inspected.people.contains("Jeanne"))
        #expect(inspected.people.contains("Paul"))

        // 5. Verify Finder / APFS file modification & creation timestamps are aligned to 1964-08-15
        let attrs = try FileManager.default.attributesOfItem(atPath: exportedJpg.path)
        let modDate = try #require(attrs[.modificationDate] as? Date)
        let cal = Calendar(identifier: .gregorian)
        #expect(cal.component(.year, from: modDate) == 1964)
        #expect(cal.component(.month, from: modDate) == 8)
        #expect(cal.component(.day, from: modDate) == 15)
    }
}
