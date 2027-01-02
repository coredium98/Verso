import AppKit
import PDFKit
import Testing
@testable import VersoApp
@testable import VersoMetadata

/// What goes on the paper, read back from the pages that macOS makes.
@Suite("Printed photos", .serialized)
@MainActor
struct PrintingTests {
    /// Prints in a file instead of on paper.
    private func printed(_ archive: Archive, perPage: Int, wide: Bool = false) throws -> PDFDocument {
        let file = archive.support.appendingPathComponent("Printed-\(perPage)-\(wide).pdf")
        let info = NSPrintInfo()
        info.paperSize = NSSize(width: 612, height: 792)
        info.jobDisposition = .save
        info.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL] = file
        let photos = archive.browser.shownPaths.compactMap(archive.browser.photo)
        let operation = PhotoPrinting.operation(for: photos, text: AppText(language: "en"), info: info)
        if wide { operation.printInfo.orientation = .landscape }
        let options = try #require(operation.printPanel.accessoryControllers.first as? PrintOptions)
        options.photosPerPage = perPage
        operation.showsPrintPanel = false
        operation.showsProgressPanel = false
        #expect(operation.run())
        return try #require(PDFDocument(url: file))
    }

    /// The part of the page that is not white.
    private func inked(_ document: PDFDocument, page number: Int) throws -> CGRect {
        let page = try #require(document.page(at: number))
        let size = page.bounds(for: .mediaBox).size
        let image = page.thumbnail(of: size, for: .mediaBox)
        let picture = try #require(image.cgImage(forProposedRect: nil, context: nil, hints: nil))
        let bitmap = NSBitmapImageRep(cgImage: picture)
        let scale = CGFloat(bitmap.pixelsWide) / size.width
        var found = CGRect.null
        for y in stride(from: 0, to: bitmap.pixelsHigh, by: 2) {
            for x in stride(from: 0, to: bitmap.pixelsWide, by: 2)
            where (bitmap.colorAt(x: x, y: y)?.usingColorSpace(.deviceRGB)?.brightnessComponent ?? 1) < 0.5 {
                found = found.union(CGRect(x: CGFloat(x) / scale, y: CGFloat(y) / scale, width: 1, height: 1))
            }
        }
        return found
    }

    @Test("Each photo has its page, as large as the paper, and several can share one")
    func printsPages() async throws {
        try await withArchive(["a.jpg", "b.jpg", "c.jpg"]) { archive in
            let alone = try printed(archive, perPage: 1)
            #expect(alone.pageCount == 3)
            let large = try inked(alone, page: 2)
            #expect(large.width > 480 && large.minX >= 16 && large.maxX <= 596, "\(large)")
            #expect(try printed(archive, perPage: 2).pageCount == 2)
            let four = try printed(archive, perPage: 4)
            #expect(four.pageCount == 1)
            #expect(try inked(four, page: 0).width > 480)
            #expect(try printed(archive, perPage: 2, wide: true).pageCount == 2)
        }
    }

    @Test("A wide photo on a high page turns to be larger")
    func turnsPhotos() async throws {
        let wide = try #require(TestPicture.grid(cell: 16).cropping(to: CGRect(x: 0, y: 0, width: 128, height: 64)))
        try await withArchive(["a.jpg", "b.jpg"], picture: wide) { archive in
            // Two on a page that is higher than wide: each one has a wide half.
            let halves = PrintedPages.cells(2, in: NSRect(x: 0, y: 0, width: 576, height: 756))
            #expect(halves.map(\.height) == [372, 372])
            #expect(halves[1].minY == 384)
            let pages = try printed(archive, perPage: 1)
            let size = try #require(pages.page(at: 0)).bounds(for: .mediaBox).size
            #expect(size.width > size.height, "Most of the photos are wide")
            let unread = archive.browser.shownPaths.compactMap(archive.browser.photo).map { photo in
                var photo = photo
                (photo.pixelWidth, photo.pixelHeight) = (nil, nil)
                return photo
            }
            let early = PhotoPrinting.operation(for: unread, text: AppText(language: "en"), info: NSPrintInfo())
            #expect(early.printInfo.orientation == .landscape, "Also before the list knows their size")
            // Two share the long side of this page, so each place is high.
            let pair = try inked(printed(archive, perPage: 2), page: 0)
            #expect(pair.height > 480, "\(pair)")
        }
    }
}
