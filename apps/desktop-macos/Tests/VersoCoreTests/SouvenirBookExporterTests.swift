import CoreGraphics
import Foundation
import ImageIO
import Testing
import UniformTypeIdentifiers
import VersoCore
import VersoMetadata

@Suite("SouvenirBookExporter Print-Ready PDF Album Tests")
struct SouvenirBookExporterTests {
    private func createSampleJPEG(url: URL, r: CGFloat, g: CGFloat, b: CGFloat) throws {
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: nil,
            width: 320,
            height: 240,
            bitsPerComponent: 8,
            bytesPerRow: 320 * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else {
            throw NSError(domain: "Test", code: 1)
        }
        ctx.setFillColor(red: r, green: g, blue: b, alpha: 1.0)
        ctx.fill(CGRect(x: 0, y: 0, width: 320, height: 240))
        guard let cg = ctx.makeImage(),
              let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else {
            throw NSError(domain: "Test", code: 2)
        }
        CGImageDestinationAddImage(dest, cg, nil)
        #expect(CGImageDestinationFinalize(dest))
    }

    @Test("Generates a valid multi-page print-ready PDF album in onePerPage and twoPerPage layouts")
    func exportsValidMultiPagePDFBook() throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("verso-book-test-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let p1 = tempDir.appendingPathComponent("photo_1.jpg")
        let p2 = tempDir.appendingPathComponent("photo_2.jpg")
        try createSampleJPEG(url: p1, r: 0.25, g: 0.45, b: 0.75)
        try createSampleJPEG(url: p2, r: 0.72, g: 0.35, b: 0.25)

        try MediaMetadataWriter.apply(
            MediaMetadataPatch(
                exifDateString: "1985:07:14 12:00:00",
                city: "Montréal",
                country: "Canada",
                caption: "Souvenir d'été en famille",
                people: ["Jeanne", "Paul"]
            ),
            toFilePath: p1.path
        )

        let onePerPagePDF = tempDir.appendingPathComponent("album_one.pdf")
        let res1 = try SouvenirBookExporter.exportPDF(
            payload: SouvenirBookPayloadDTO(
                filePaths: [p1.path, p2.path],
                title: "Vacances 1985",
                subtitle: "Famille",
                layout: "onePerPage",
                outputPath: onePerPagePDF.path
            ),
            destinationURL: onePerPagePDF
        )
        #expect(res1.pageCount == 3) // 1 cover + 2 single-photo pages
        #expect(res1.photoCount == 2)
        let pdfDoc1 = CGPDFDocument(onePerPagePDF as CFURL)
        #expect(pdfDoc1 != nil)
        #expect(pdfDoc1?.numberOfPages == 3)

        let twoPerPagePDF = tempDir.appendingPathComponent("album_two.pdf")
        let res2 = try SouvenirBookExporter.exportPDF(
            payload: SouvenirBookPayloadDTO(
                filePaths: [p1.path, p2.path],
                title: "Vacances 1985",
                subtitle: nil,
                layout: "twoPerPage",
                outputPath: twoPerPagePDF.path
            ),
            destinationURL: twoPerPagePDF
        )
        #expect(res2.pageCount == 2) // 1 cover + 1 two-photo spread
        let pdfDoc2 = CGPDFDocument(twoPerPagePDF as CFURL)
        #expect(pdfDoc2?.numberOfPages == 2)
    }
}
