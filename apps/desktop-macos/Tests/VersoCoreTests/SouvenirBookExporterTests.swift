import CoreGraphics
import Foundation
import ImageIO
import Testing
import UniformTypeIdentifiers
import VersoMetadata

@Suite("SouvenirBookExporter Apple-Editorial Print-Ready PDF Album Tests")
struct SouvenirBookExporterTests {
    private func createSampleJPEG(url: URL, r: CGFloat, g: CGFloat, b: CGFloat) throws {
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: nil,
            width: 360,
            height: 260,
            bitsPerComponent: 8,
            bytesPerRow: 360 * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else {
            throw NSError(domain: "Test", code: 1)
        }
        ctx.setFillColor(red: r, green: g, blue: b, alpha: 1.0)
        ctx.fill(CGRect(x: 0, y: 0, width: 360, height: 260))
        guard let cg = ctx.makeImage(),
              let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else {
            throw NSError(domain: "Test", code: 2)
        }
        CGImageDestinationAddImage(dest, cg, nil)
        #expect(CGImageDestinationFinalize(dest))
    }

    @Test("Formats French and English editorial capture dates cleanly")
    func formatsEditorialDates() {
        #expect(SouvenirBookExporter.formatHumanDate("1985:07:14 12:00:00", isEnglish: false) == "14 juillet 1985")
        #expect(SouvenirBookExporter.formatHumanDate("1985:07:01 12:00:00", isEnglish: false) == "1er juillet 1985")
        #expect(SouvenirBookExporter.formatHumanDate("1985:07:14 12:00:00", isEnglish: true) == "July 14, 1985")
        #expect(SouvenirBookExporter.formatHumanDate("1978", isEnglish: false) == "1978")
        #expect(SouvenirBookExporter.formatHumanDate(":::::::", isEnglish: false) == nil)
    }

    @Test("Generates valid Apple-editorial multi-page PDFs across themes and layouts (onePerPage, twoPerPage, mosaicGrid)")
    func exportsValidMultiPagePDFBook() throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("verso-book-test-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let p1 = tempDir.appendingPathComponent("photo_1.jpg")
        let p2 = tempDir.appendingPathComponent("photo_2.jpg")
        let p3 = tempDir.appendingPathComponent("photo_3.jpg")
        try createSampleJPEG(url: p1, r: 0.25, g: 0.45, b: 0.75)
        try createSampleJPEG(url: p2, r: 0.72, g: 0.35, b: 0.25)
        try createSampleJPEG(url: p3, r: 0.30, g: 0.62, b: 0.42)

        try writeMetadata(
            MediaMetadataPatch(
                exifDateString: "1985:07:14 12:00:00",
                city: "Montréal",
                country: "Canada",
                caption: "Souvenir d'été en famille",
                people: ["Jeanne", "Paul"]
            ),
            to: p1,
            core: makeSharedCore(in: tempDir)
        )

        let onePerPagePDF = tempDir.appendingPathComponent("album_one.pdf")
        let core = makeSharedCore(in: tempDir)
        let res1 = try SouvenirBookExporter.exportPDF(
            payload: SouvenirBookPayloadDTO(
                filePaths: [p1.path, p2.path],
                title: "Vacances 1985",
                subtitle: "Famille",
                layout: "onePerPage",
                theme: "appleWhite",
                language: "fr",
                sortChronologically: true,
                outputPath: onePerPagePDF.path
            ),
            destinationURL: onePerPagePDF,
            core: core
        )
        #expect(res1.pageCount == 3) // 1 cover + 2 single-photo pages
        #expect(res1.photoCount == 2)
        let pdfDoc1 = CGPDFDocument(onePerPagePDF as CFURL)
        #expect(pdfDoc1?.numberOfPages == 3)

        let twoPerPagePDF = tempDir.appendingPathComponent("album_two.pdf")
        let res2 = try SouvenirBookExporter.exportPDF(
            payload: SouvenirBookPayloadDTO(
                filePaths: [p1.path, p2.path],
                title: "Vacances 1985",
                subtitle: nil,
                layout: "twoPerPage",
                theme: "warmLinen",
                language: "fr",
                sortChronologically: true,
                outputPath: twoPerPagePDF.path
            ),
            destinationURL: twoPerPagePDF,
            core: core
        )
        #expect(res2.pageCount == 2) // 1 cover + 1 diptych spread
        #expect(CGPDFDocument(twoPerPagePDF as CFURL)?.numberOfPages == 2)

        let mosaicPDF = tempDir.appendingPathComponent("album_mosaic.pdf")
        let res3 = try SouvenirBookExporter.exportPDF(
            payload: SouvenirBookPayloadDTO(
                filePaths: [p1.path, p2.path, p3.path],
                title: "Monographie",
                subtitle: "1985",
                layout: "mosaicGrid",
                theme: "museumDark",
                language: "en",
                sortChronologically: true,
                outputPath: mosaicPDF.path
            ),
            destinationURL: mosaicPDF,
            core: core
        )
        #expect(res3.pageCount == 2) // 1 triptych cover + 1 three-photo mosaic spread
        #expect(CGPDFDocument(mosaicPDF as CFURL)?.numberOfPages == 2)
    }
}
