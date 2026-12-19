import CoreGraphics
import CoreText
import Foundation
import ImageIO
import VersoCore

public struct SouvenirBookPayloadDTO: Codable, Sendable {
    public let filePaths: [String]
    public let title: String
    public let subtitle: String?
    public let layout: String // "onePerPage" | "twoPerPage" | "mosaicGrid"
    public let theme: String? // "appleWhite" | "warmLinen" | "museumDark"
    public let language: String? // "fr" | "en"
    public let sortChronologically: Bool?
    public let outputPath: String?

    public init(
        filePaths: [String],
        title: String,
        subtitle: String? = nil,
        layout: String = "onePerPage",
        theme: String? = "appleWhite",
        language: String? = "fr",
        sortChronologically: Bool? = true,
        outputPath: String? = nil
    ) {
        self.filePaths = filePaths
        self.title = title
        self.subtitle = subtitle
        self.layout = layout
        self.theme = theme
        self.language = language
        self.sortChronologically = sortChronologically
        self.outputPath = outputPath
    }
}

public struct SouvenirBookResultDTO: Codable, Sendable, Equatable {
    public let outputPath: String?
    public let pageCount: Int
    public let photoCount: Int
    public let cancelled: Bool

    public init(
        outputPath: String?,
        pageCount: Int,
        photoCount: Int,
        cancelled: Bool = false
    ) {
        self.outputPath = outputPath
        self.pageCount = pageCount
        self.photoCount = photoCount
        self.cancelled = cancelled
    }
}

private struct BookThemePalette {
    let background: (CGFloat, CGFloat, CGFloat)
    let matFill: (CGFloat, CGFloat, CGFloat)
    let matStroke: (CGFloat, CGFloat, CGFloat)
    let matPadding: CGFloat
    let shadowAlpha: CGFloat
    let shadowBlur: CGFloat
    let inkPrimary: (CGFloat, CGFloat, CGFloat)
    let inkSecondary: (CGFloat, CGFloat, CGFloat)
    let inkTertiary: (CGFloat, CGFloat, CGFloat)
    let hairline: (CGFloat, CGFloat, CGFloat)
    let accent: (CGFloat, CGFloat, CGFloat)

    static func resolve(_ id: String?) -> BookThemePalette {
        switch id {
        case "warmLinen":
            return BookThemePalette(
                background: (0.976, 0.965, 0.945),
                matFill: (1.0, 1.0, 1.0),
                matStroke: (0.875, 0.847, 0.808),
                matPadding: 6,
                shadowAlpha: 0.13,
                shadowBlur: 12,
                inkPrimary: (0.145, 0.125, 0.106),
                inkSecondary: (0.420, 0.388, 0.353),
                inkTertiary: (0.545, 0.514, 0.478),
                hairline: (0.875, 0.847, 0.808),
                accent: (0.722, 0.243, 0.298)
            )
        case "museumDark":
            return BookThemePalette(
                background: (0.071, 0.071, 0.078),
                matFill: (0.985, 0.985, 0.988),
                matStroke: (0.28, 0.28, 0.31),
                matPadding: 5,
                shadowAlpha: 0.45,
                shadowBlur: 18,
                inkPrimary: (0.961, 0.961, 0.969),
                inkSecondary: (0.631, 0.631, 0.651),
                inkTertiary: (0.450, 0.450, 0.480),
                hairline: (0.21, 0.21, 0.24),
                accent: (0.910, 0.320, 0.520)
            )
        default: // "appleWhite"
            return BookThemePalette(
                background: (1.0, 1.0, 1.0),
                matFill: (1.0, 1.0, 1.0),
                matStroke: (0.90, 0.90, 0.92),
                matPadding: 5,
                shadowAlpha: 0.11,
                shadowBlur: 14,
                inkPrimary: (0.114, 0.114, 0.122),
                inkSecondary: (0.431, 0.431, 0.451),
                inkTertiary: (0.525, 0.525, 0.545),
                hairline: (0.898, 0.898, 0.918),
                accent: (0.784, 0.114, 0.380)
            )
        }
    }

    func cgColor(_ rgb: (CGFloat, CGFloat, CGFloat), alpha: CGFloat = 1.0) -> CGColor {
        CGColor(red: rgb.0, green: rgb.1, blue: rgb.2, alpha: alpha)
    }
}

/// 100% local Apple-editorial print-ready PDF family souvenir book generator using CoreGraphics + CoreText.
public enum SouvenirBookExporter {
    public enum ExportError: LocalizedError {
        case emptySelection
        case contextCreationFailed(String)

        public var errorDescription: String? {
            switch self {
            case .emptySelection:
                return "No local photos available to export into the PDF souvenir album."
            case .contextCreationFailed(let path):
                return "Unable to create PDF document at \(path)."
            }
        }
    }

    private struct Entry {
        let path: String
        let meta: MediaMetadataSummary?
        let sortKey: String
    }

    public static func exportPDF(
        payload: SouvenirBookPayloadDTO,
        destinationURL: URL
    ) throws -> SouvenirBookResultDTO {
        let localPaths = payload.filePaths.filter { FileManager.default.fileExists(atPath: $0) }
        guard !localPaths.isEmpty else {
            throw ExportError.emptySelection
        }

        let isEnglish = (payload.language ?? "fr").lowercased().hasPrefix("en")
        let palette = BookThemePalette.resolve(payload.theme)
        let shouldSort = payload.sortChronologically ?? true

        var entries: [Entry] = localPaths.map { path in
            let meta = MediaMetadataInspector.inspect(filePath: path, allowCloudDownload: false)
            let rawDate = meta?.captureDateRaw?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let sortDate = rawDate.isEmpty ? "9999:99:99" : rawDate
            let filename = URL(fileURLWithPath: path).lastPathComponent.lowercased()
            return Entry(path: path, meta: meta, sortKey: "\(sortDate)|\(filename)")
        }
        if shouldSort {
            entries.sort { $0.sortKey < $1.sortKey }
        }

        var mediaBox = CGRect(x: 0, y: 0, width: 612, height: 792) // US Letter (8.5 x 11 in)
        let bookTitle = payload.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? "Album Verso"
            : payload.title.trimmingCharacters(in: .whitespacesAndNewlines)

        let pdfInfo: [CFString: Any] = [
            kCGPDFContextTitle: bookTitle,
            kCGPDFContextCreator: "Verso",
        ]
        guard let ctx = CGContext(destinationURL as CFURL, mediaBox: &mediaBox, pdfInfo as CFDictionary) else {
            throw ExportError.contextCreationFailed(destinationURL.path)
        }

        let years = entries.compactMap { entry -> String? in
            guard let raw = entry.meta?.captureDateRaw, raw.count >= 4 else { return nil }
            let prefix = String(raw.prefix(4))
            return Int(prefix) != nil ? prefix : nil
        }.sorted()
        let dateRange: String? = {
            guard let first = years.first else { return nil }
            if let last = years.last, last != first {
                return "\(first) - \(last)"
            }
            return first
        }()

        var peopleOrdered: [String] = []
        var peopleSeen = Set<String>()
        for entry in entries {
            guard let meta = entry.meta else { continue }
            for name in meta.people + meta.faceRegions.map(\.name) {
                let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !clean.isEmpty else { continue }
                if peopleSeen.insert(clean.lowercased()).inserted {
                    peopleOrdered.append(clean)
                }
            }
        }

        var pageCount = 0

        // MARK: Page 1 - Apple Editorial Photobook Cover
        ctx.beginPDFPage(nil)
        pageCount += 1
        drawPageBackground(ctx: ctx, rect: mediaBox, palette: palette)
        drawEditorialCover(
            ctx: ctx,
            entries: entries,
            title: bookTitle,
            subtitle: payload.subtitle?.trimmingCharacters(in: .whitespacesAndNewlines),
            dateRange: dateRange,
            peopleOrdered: peopleOrdered,
            isEnglish: isEnglish,
            palette: palette
        )
        ctx.endPDFPage()

        // MARK: Interior Spreads
        let layout = payload.layout
        let perPage: Int
        switch layout {
        case "twoPerPage":
            perPage = 2
        case "mosaicGrid":
            perPage = 4
        default:
            perPage = 1
        }

        var idx = 0
        while idx < entries.count {
            let remaining = entries.count - idx
            let chunkSize: Int
            if layout == "mosaicGrid" {
                // Avoid orphan 1-photo trailing pages when possible by balancing 3 + 2 instead of 4 + 1
                if remaining == 5 {
                    chunkSize = 3
                } else {
                    chunkSize = min(4, remaining)
                }
            } else {
                chunkSize = min(perPage, remaining)
            }

            let slice = Array(entries[idx..<(idx + chunkSize)])
            ctx.beginPDFPage(nil)
            pageCount += 1
            drawPageBackground(ctx: ctx, rect: mediaBox, palette: palette)

            let pageContext = buildPageHeaderContext(entries: slice)
            drawRunningChrome(
                ctx: ctx,
                bookTitle: bookTitle,
                pageContext: pageContext,
                pageNumber: pageCount,
                palette: palette
            )

            if slice.count == 1, let single = slice.first {
                drawMonographSinglePage(
                    ctx: ctx,
                    entry: single,
                    isEnglish: isEnglish,
                    palette: palette
                )
            } else if slice.count == 2 {
                drawDiptychTwoPage(
                    ctx: ctx,
                    entries: slice,
                    isEnglish: isEnglish,
                    palette: palette
                )
            } else if slice.count == 3 {
                drawMosaicThreePage(
                    ctx: ctx,
                    entries: slice,
                    isEnglish: isEnglish,
                    palette: palette
                )
            } else {
                drawMosaicFourPage(
                    ctx: ctx,
                    entries: slice,
                    isEnglish: isEnglish,
                    palette: palette
                )
            }

            ctx.endPDFPage()
            idx += chunkSize
        }

        ctx.closePDF()

        return SouvenirBookResultDTO(
            outputPath: destinationURL.path,
            pageCount: pageCount,
            photoCount: entries.count,
            cancelled: false
        )
    }

    // MARK: - Editorial Cover Composition

    private static func drawEditorialCover(
        ctx: CGContext,
        entries: [Entry],
        title: String,
        subtitle: String?,
        dateRange: String?,
        peopleOrdered: [String],
        isEnglish: Bool,
        palette: BookThemePalette
    ) {
        let heroBox = CGRect(x: 56, y: 318, width: 500, height: 404)

        if entries.count >= 3 {
            // Signature Apple Photobook asymmetric editorial triptych
            let gutter: CGFloat = 12
            let leftW: CGFloat = 316
            let rightW: CGFloat = heroBox.width - leftW - gutter
            let rightH: CGFloat = (heroBox.height - gutter) / 2.0

            let leftRect = CGRect(x: heroBox.minX, y: heroBox.minY, width: leftW, height: heroBox.height)
            let topRightRect = CGRect(x: heroBox.minX + leftW + gutter, y: heroBox.minY + rightH + gutter, width: rightW, height: rightH)
            let bottomRightRect = CGRect(x: heroBox.minX + leftW + gutter, y: heroBox.minY, width: rightW, height: rightH)

            let targets = [(entries[0], leftRect), (entries[1], topRightRect), (entries[2], bottomRightRect)]
            for (entry, rect) in targets {
                if let cg = FaceDetector.decodeUprightCGImage(inFilePath: entry.path, maxPixelSize: 1600) {
                    drawFramedPhoto(
                        ctx: ctx,
                        image: cg,
                        box: rect,
                        mode: .smartFill(entry.meta?.faceRegions ?? []),
                        palette: palette
                    )
                }
            }
        } else if entries.count == 2 {
            let gutter: CGFloat = 14
            let slotW = (heroBox.width - gutter) / 2.0
            let leftRect = CGRect(x: heroBox.minX, y: heroBox.minY + 14, width: slotW, height: heroBox.height - 28)
            let rightRect = CGRect(x: heroBox.minX + slotW + gutter, y: heroBox.minY + 14, width: slotW, height: heroBox.height - 28)
            for (entry, rect) in [(entries[0], leftRect), (entries[1], rightRect)] {
                if let cg = FaceDetector.decodeUprightCGImage(inFilePath: entry.path, maxPixelSize: 1600) {
                    drawFramedPhoto(
                        ctx: ctx,
                        image: cg,
                        box: rect,
                        mode: .smartFill(entry.meta?.faceRegions ?? []),
                        palette: palette
                    )
                }
            }
        } else if let first = entries.first,
                  let cg = FaceDetector.decodeUprightCGImage(inFilePath: first.path, maxPixelSize: 1800) {
            drawFramedPhoto(ctx: ctx, image: cg, box: heroBox, mode: .aspectFit, palette: palette)
        }

        // Uppercase tracked archival kicker
        var kickerParts: [String] = []
        if let dr = dateRange {
            kickerParts.append(dr)
        }
        let photoWord = isEnglish
            ? (entries.count == 1 ? "PHOTOGRAPH" : "PHOTOGRAPHS")
            : (entries.count == 1 ? "PHOTOGRAPHIE" : "PHOTOGRAPHIES")
        kickerParts.append("\(entries.count) \(photoWord)")

        drawEditorialText(
            ctx: ctx,
            text: kickerParts.joined(separator: "   ·   "),
            rect: CGRect(x: 64, y: 262, width: 484, height: 22),
            fontName: "HelveticaNeue-Medium",
            fontSize: 8.5,
            color: palette.cgColor(palette.inkSecondary),
            alignment: .center,
            kern: 2.0,
            lineSpacing: 2
        )

        // Serif Display Title (measured dynamically so 1-line and 2-line titles keep golden vertical rhythm)
        let titleFontSize: CGFloat = title.count > 34 ? 23 : (title.count > 22 ? 27 : 31)
        let titleHeight = measureEditorialTextHeight(
            text: title,
            width: 484,
            fontName: "Georgia-Bold",
            fontSize: titleFontSize,
            kern: -0.3,
            lineSpacing: 4
        )
        let clampedTitleH = min(84, max(34, ceil(titleHeight) + 6))
        let titleTopY: CGFloat = 250
        let titleBottomY = titleTopY - clampedTitleH

        drawEditorialText(
            ctx: ctx,
            text: title,
            rect: CGRect(x: 64, y: titleBottomY, width: 484, height: clampedTitleH),
            fontName: "Georgia-Bold",
            fontSize: titleFontSize,
            color: palette.cgColor(palette.inkPrimary),
            alignment: .center,
            kern: -0.3,
            lineSpacing: 4
        )

        // Balanced accent rule 14pt below title
        let ruleY = titleBottomY - 14
        ctx.saveGState()
        ctx.setFillColor(palette.cgColor(palette.accent))
        ctx.fill(CGRect(x: (612 - 36) / 2.0, y: ruleY, width: 36, height: 1.5))
        ctx.restoreGState()

        var nextBlockTopY = ruleY - 16
        if let sub = subtitle, !sub.isEmpty {
            let subH: CGFloat = 26
            drawEditorialText(
                ctx: ctx,
                text: sub,
                rect: CGRect(x: 72, y: nextBlockTopY - subH, width: 468, height: subH),
                fontName: "HelveticaNeue-Light",
                fontSize: 13.0,
                color: palette.cgColor(palette.inkSecondary),
                alignment: .center,
                kern: 0.3,
                lineSpacing: 3
            )
            nextBlockTopY -= (subH + 10)
        }

        if !peopleOrdered.isEmpty {
            let prefix = isEnglish ? "Featuring " : "Avec "
            let shown = peopleOrdered.prefix(8).joined(separator: ", ")
            let suffix = peopleOrdered.count > 8 ? "…" : ""
            let peopleH: CGFloat = 38
            drawEditorialText(
                ctx: ctx,
                text: "\(prefix)\(shown)\(suffix)",
                rect: CGRect(x: 84, y: max(64, nextBlockTopY - peopleH), width: 444, height: peopleH),
                fontName: "Georgia-Italic",
                fontSize: 10.5,
                color: palette.cgColor(palette.inkTertiary),
                alignment: .center,
                kern: 0.1,
                lineSpacing: 3
            )
        }

        drawEditorialText(
            ctx: ctx,
            text: isEnglish ? "VERSO  ·  PRIVATE ARCHIVE" : "VERSO  ·  ARCHIVE PRIVÉE",
            rect: CGRect(x: 64, y: 36, width: 484, height: 18),
            fontName: "HelveticaNeue-Medium",
            fontSize: 7.5,
            color: palette.cgColor(palette.inkTertiary),
            alignment: .center,
            kern: 2.2,
            lineSpacing: 1
        )
    }

    // MARK: - Interior Layouts

    private static func drawMonographSinglePage(
        ctx: CGContext,
        entry: Entry,
        isEnglish: Bool,
        palette: BookThemePalette
    ) {
        let photoBox = CGRect(x: 56, y: 248, width: 500, height: 470)
        if let cg = FaceDetector.decodeUprightCGImage(inFilePath: entry.path, maxPixelSize: 2200) {
            drawFramedPhoto(ctx: ctx, image: cg, box: photoBox, mode: .aspectFit, palette: palette)
        }

        // Subtle centered divider rule above editorial caption
        ctx.saveGState()
        ctx.setFillColor(palette.cgColor(palette.hairline))
        ctx.fill(CGRect(x: (612 - 36) / 2.0, y: 224, width: 36, height: 0.75))
        ctx.restoreGState()

        drawEditorialCaptionBlock(
            ctx: ctx,
            entry: entry,
            box: CGRect(x: 78, y: 64, width: 456, height: 150),
            compact: false,
            isEnglish: isEnglish,
            palette: palette
        )
    }

    private static func drawDiptychTwoPage(
        ctx: CGContext,
        entries: [Entry],
        isEnglish: Bool,
        palette: BookThemePalette
    ) {
        // Top print + caption
        let topPhotoBox = CGRect(x: 56, y: 472, width: 500, height: 246)
        let topCapBox = CGRect(x: 78, y: 406, width: 456, height: 56)
        if let cg = FaceDetector.decodeUprightCGImage(inFilePath: entries[0].path, maxPixelSize: 1800) {
            drawFramedPhoto(ctx: ctx, image: cg, box: topPhotoBox, mode: .aspectFit, palette: palette)
        }
        drawEditorialCaptionBlock(ctx: ctx, entry: entries[0], box: topCapBox, compact: true, isEnglish: isEnglish, palette: palette)

        // Subtle mid-page hairline divider
        ctx.saveGState()
        ctx.setFillColor(palette.cgColor(palette.hairline))
        ctx.fill(CGRect(x: 246, y: 392, width: 120, height: 0.5))
        ctx.restoreGState()

        // Bottom print + caption
        if entries.count > 1 {
            let botPhotoBox = CGRect(x: 56, y: 132, width: 500, height: 246)
            let botCapBox = CGRect(x: 78, y: 66, width: 456, height: 56)
            if let cg = FaceDetector.decodeUprightCGImage(inFilePath: entries[1].path, maxPixelSize: 1800) {
                drawFramedPhoto(ctx: ctx, image: cg, box: botPhotoBox, mode: .aspectFit, palette: palette)
            }
            drawEditorialCaptionBlock(ctx: ctx, entry: entries[1], box: botCapBox, compact: true, isEnglish: isEnglish, palette: palette)
        }
    }

    private static func drawMosaicThreePage(
        ctx: CGContext,
        entries: [Entry],
        isEnglish: Bool,
        palette: BookThemePalette
    ) {
        // 1 large full-width hero print on top + 2 balanced side-by-side prints below
        let heroBox = CGRect(x: 56, y: 410, width: 500, height: 308)
        let heroCap = CGRect(x: 56, y: 368, width: 500, height: 34)
        if let cg = FaceDetector.decodeUprightCGImage(inFilePath: entries[0].path, maxPixelSize: 1800) {
            drawFramedPhoto(
                ctx: ctx,
                image: cg,
                box: heroBox,
                mode: .smartFill(entries[0].meta?.faceRegions ?? []),
                palette: palette
            )
        }
        drawMiniCaption(ctx: ctx, entry: entries[0], box: heroCap, isEnglish: isEnglish, palette: palette)

        let gutter: CGFloat = 16
        let colW = (500 - gutter) / 2.0
        for col in 0..<2 where (col + 1) < entries.count {
            let entry = entries[col + 1]
            let x = 56 + CGFloat(col) * (colW + gutter)
            let photoBox = CGRect(x: x, y: 108, width: colW, height: 244)
            let capBox = CGRect(x: x, y: 66, width: colW, height: 34)
            if let cg = FaceDetector.decodeUprightCGImage(inFilePath: entry.path, maxPixelSize: 1400) {
                drawFramedPhoto(
                    ctx: ctx,
                    image: cg,
                    box: photoBox,
                    mode: .smartFill(entry.meta?.faceRegions ?? []),
                    palette: palette
                )
            }
            drawMiniCaption(ctx: ctx, entry: entry, box: capBox, isEnglish: isEnglish, palette: palette)
        }
    }

    private static func drawMosaicFourPage(
        ctx: CGContext,
        entries: [Entry],
        isEnglish: Bool,
        palette: BookThemePalette
    ) {
        let gutterX: CGFloat = 16
        let colW = (500 - gutterX) / 2.0
        let photoH: CGFloat = 266
        let rowOriginsY: [CGFloat] = [452, 114]

        for (i, entry) in entries.prefix(4).enumerated() {
            let row = i / 2
            let col = i % 2
            let x = 56 + CGFloat(col) * (colW + gutterX)
            let photoY = rowOriginsY[row]
            let photoBox = CGRect(x: x, y: photoY, width: colW, height: photoH)
            let capBox = CGRect(x: x, y: photoY - 40, width: colW, height: 34)

            if let cg = FaceDetector.decodeUprightCGImage(inFilePath: entry.path, maxPixelSize: 1400) {
                drawFramedPhoto(
                    ctx: ctx,
                    image: cg,
                    box: photoBox,
                    mode: .smartFill(entry.meta?.faceRegions ?? []),
                    palette: palette
                )
            }
            drawMiniCaption(ctx: ctx, entry: entry, box: capBox, isEnglish: isEnglish, palette: palette)
        }
    }

    // MARK: - Editorial Typography & Running Chrome

    private static func drawRunningChrome(
        ctx: CGContext,
        bookTitle: String,
        pageContext: String?,
        pageNumber: Int,
        palette: BookThemePalette
    ) {
        drawEditorialText(
            ctx: ctx,
            text: bookTitle.uppercased(),
            rect: CGRect(x: 56, y: 748, width: 260, height: 16),
            fontName: "HelveticaNeue-Medium",
            fontSize: 7.5,
            color: palette.cgColor(palette.inkTertiary),
            alignment: .left,
            kern: 1.5,
            lineSpacing: 1
        )

        if let context = pageContext, !context.isEmpty {
            drawEditorialText(
                ctx: ctx,
                text: context.uppercased(),
                rect: CGRect(x: 316, y: 748, width: 240, height: 16),
                fontName: "HelveticaNeue-Light",
                fontSize: 7.5,
                color: palette.cgColor(palette.inkTertiary),
                alignment: .right,
                kern: 1.2,
                lineSpacing: 1
            )
        }

        ctx.saveGState()
        ctx.setFillColor(palette.cgColor(palette.hairline))
        ctx.fill(CGRect(x: 56, y: 740, width: 500, height: 0.5))
        ctx.restoreGState()

        // Book-binding alternating folio numbers (even left, odd right)
        let folio = String(format: "%02d", pageNumber)
        let isEven = pageNumber % 2 == 0
        drawEditorialText(
            ctx: ctx,
            text: folio,
            rect: CGRect(x: isEven ? 56 : 508, y: 28, width: 48, height: 16),
            fontName: "HelveticaNeue-Light",
            fontSize: 8.5,
            color: palette.cgColor(palette.inkTertiary),
            alignment: isEven ? .left : .right,
            kern: 1.0,
            lineSpacing: 1
        )
    }

    private static func drawEditorialCaptionBlock(
        ctx: CGContext,
        entry: Entry,
        box: CGRect,
        compact: Bool,
        isEnglish: Bool,
        palette: BookThemePalette
    ) {
        let formattedDate = formatHumanDate(entry.meta?.captureDateRaw, isEnglish: isEnglish)
        let place = formatPlace(entry.meta)
        let people = extractUniquePeople(entry.meta)
        let caption = entry.meta?.caption?.trimmingCharacters(in: .whitespacesAndNewlines)
        let fallbackName = URL(fileURLWithPath: entry.path).deletingPathExtension().lastPathComponent

        var cursorY = box.maxY

        // Headline: Date (or Place, or clean stem if completely untagged)
        let headline: String
        var subParts: [String] = []
        if let d = formattedDate {
            headline = d
            if let p = place { subParts.append(p) }
        } else if let p = place {
            headline = p
        } else {
            headline = fallbackName
        }

        let headH: CGFloat = compact ? 18 : 22
        cursorY -= headH
        drawEditorialText(
            ctx: ctx,
            text: headline,
            rect: CGRect(x: box.minX, y: cursorY, width: box.width, height: headH),
            fontName: "Georgia-Bold",
            fontSize: compact ? 11.5 : 13.5,
            color: palette.cgColor(palette.inkPrimary),
            alignment: .center,
            kern: 0.0,
            lineSpacing: 2
        )

        if !people.isEmpty {
            let peoplePrefix = isEnglish ? "With " : "Avec "
            subParts.append("\(peoplePrefix)\(people.joined(separator: ", "))")
        }

        if !subParts.isEmpty {
            let subH: CGFloat = compact ? 16 : 18
            cursorY -= (subH + 2)
            drawEditorialText(
                ctx: ctx,
                text: subParts.joined(separator: "  ·  "),
                rect: CGRect(x: box.minX, y: cursorY, width: box.width, height: subH),
                fontName: "HelveticaNeue-Medium",
                fontSize: compact ? 8.5 : 9.5,
                color: palette.cgColor(palette.inkSecondary),
                alignment: .center,
                kern: 0.4,
                lineSpacing: 2
            )
        }

        if let cap = caption, !cap.isEmpty {
            let remainingH = max(18, cursorY - box.minY - 4)
            drawEditorialText(
                ctx: ctx,
                text: cap,
                rect: CGRect(x: box.minX, y: box.minY, width: box.width, height: remainingH),
                fontName: "Georgia-Italic",
                fontSize: compact ? 9.5 : 11.0,
                color: palette.cgColor(palette.inkSecondary),
                alignment: .center,
                kern: 0.1,
                lineSpacing: compact ? 2.5 : 4.5
            )
        }
    }

    private static func drawMiniCaption(
        ctx: CGContext,
        entry: Entry,
        box: CGRect,
        isEnglish: Bool,
        palette: BookThemePalette
    ) {
        let formattedDate = formatHumanDate(entry.meta?.captureDateRaw, isEnglish: isEnglish)
        let place = formatPlace(entry.meta)
        let people = extractUniquePeople(entry.meta)
        let caption = entry.meta?.caption?.trimmingCharacters(in: .whitespacesAndNewlines)

        let line1Parts = [formattedDate, place].compactMap { $0 }
        let line1 = line1Parts.isEmpty
            ? URL(fileURLWithPath: entry.path).deletingPathExtension().lastPathComponent
            : line1Parts.joined(separator: " · ")

        drawEditorialText(
            ctx: ctx,
            text: line1,
            rect: CGRect(x: box.minX, y: box.maxY - 15, width: box.width, height: 15),
            fontName: "HelveticaNeue-Medium",
            fontSize: 8.5,
            color: palette.cgColor(palette.inkPrimary),
            alignment: .left,
            kern: 0.1,
            lineSpacing: 1
        )

        let secondary: String?
        if let cap = caption, !cap.isEmpty {
            secondary = cap
        } else if !people.isEmpty {
            secondary = people.joined(separator: ", ")
        } else {
            secondary = nil
        }

        if let sec = secondary {
            drawEditorialText(
                ctx: ctx,
                text: sec,
                rect: CGRect(x: box.minX, y: box.minY, width: box.width, height: max(14, box.height - 17)),
                fontName: "Georgia-Italic",
                fontSize: 8.5,
                color: palette.cgColor(palette.inkSecondary),
                alignment: .left,
                kern: 0.0,
                lineSpacing: 1.5
            )
        }
    }

    // MARK: - Museum Photo Rendering (Soft Shadow + Passe-Partout Mat + Face-Aware Smart Crop)

    private enum PhotoFramingMode {
        case aspectFit
        case smartFill([FaceRegion])
    }

    private static func drawPageBackground(ctx: CGContext, rect: CGRect, palette: BookThemePalette) {
        ctx.saveGState()
        ctx.setFillColor(palette.cgColor(palette.background))
        ctx.fill(rect)
        ctx.restoreGState()
    }

    private static func drawFramedPhoto(
        ctx: CGContext,
        image: CGImage,
        box: CGRect,
        mode: PhotoFramingMode,
        palette: BookThemePalette
    ) {
        let iw = CGFloat(max(1, image.width))
        let ih = CGFloat(max(1, image.height))
        let pad = palette.matPadding

        switch mode {
        case .aspectFit:
            let innerBox = box.insetBy(dx: pad, dy: pad)
            let scale = min(innerBox.width / iw, innerBox.height / ih)
            let drawW = iw * scale
            let drawH = ih * scale
            let imageRect = CGRect(
                x: innerBox.minX + (innerBox.width - drawW) / 2.0,
                y: innerBox.minY + (innerBox.height - drawH) / 2.0,
                width: drawW,
                height: drawH
            )
            let matRect = imageRect.insetBy(dx: -pad, dy: -pad)
            drawMatAndShadow(ctx: ctx, matRect: matRect, palette: palette)

            ctx.saveGState()
            ctx.interpolationQuality = .high
            ctx.draw(image, in: imageRect)
            ctx.restoreGState()

        case .smartFill(let faces):
            let matRect = box
            let imageRect = box.insetBy(dx: pad, dy: pad)
            drawMatAndShadow(ctx: ctx, matRect: matRect, palette: palette)

            // Compute face-aware focal point (top-left normalized coords -> CoreGraphics bottom-left)
            let focusX: CGFloat
            let focusYTop: CGFloat
            if !faces.isEmpty {
                focusX = CGFloat(faces.map(\.x).reduce(0, +) / Double(faces.count))
                focusYTop = CGFloat(faces.map(\.y).reduce(0, +) / Double(faces.count))
            } else {
                // Subtle golden upper-third bias prevents cropping heads in portrait/group shots
                focusX = 0.5
                focusYTop = 0.38
            }

            let scale = max(imageRect.width / iw, imageRect.height / ih)
            let scaledW = iw * scale
            let scaledH = ih * scale

            let desiredX = imageRect.midX - (focusX * scaledW)
            let focusYBottom = 1.0 - focusYTop
            let desiredY = imageRect.midY - (focusYBottom * scaledH)

            let clampedX = min(imageRect.minX, max(imageRect.maxX - scaledW, desiredX))
            let clampedY = min(imageRect.minY, max(imageRect.maxY - scaledH, desiredY))

            ctx.saveGState()
            ctx.clip(to: imageRect)
            ctx.interpolationQuality = .high
            ctx.draw(image, in: CGRect(x: clampedX, y: clampedY, width: scaledW, height: scaledH))
            ctx.restoreGState()
        }
    }

    private static func drawMatAndShadow(ctx: CGContext, matRect: CGRect, palette: BookThemePalette) {
        ctx.saveGState()
        ctx.setShadow(
            offset: CGSize(width: 0, height: -4),
            blur: palette.shadowBlur,
            color: CGColor(red: 0, green: 0, blue: 0, alpha: palette.shadowAlpha)
        )
        ctx.setFillColor(palette.cgColor(palette.matFill))
        ctx.fill(matRect)
        ctx.restoreGState()

        ctx.saveGState()
        ctx.setStrokeColor(palette.cgColor(palette.matStroke))
        ctx.setLineWidth(0.5)
        ctx.stroke(matRect)
        ctx.restoreGState()
    }

    // MARK: - CoreText Rich Typography Helper

    private static func measureEditorialTextHeight(
        text: String,
        width: CGFloat,
        fontName: String,
        fontSize: CGFloat,
        kern: CGFloat,
        lineSpacing: CGFloat
    ) -> CGFloat {
        let font = CTFontCreateWithName(fontName as CFString, fontSize, nil)
        var spacingValue = lineSpacing
        let paragraphStyle: CTParagraphStyle = withUnsafeBytes(of: &spacingValue) { buf in
            let setting = CTParagraphStyleSetting(
                spec: .lineSpacingAdjustment,
                valueSize: MemoryLayout<CGFloat>.size,
                value: buf.baseAddress!
            )
            return CTParagraphStyleCreate([setting], 1)
        }
        let attrs: [CFString: Any] = [
            kCTFontAttributeName: font,
            kCTParagraphStyleAttributeName: paragraphStyle,
            kCTKernAttributeName: NSNumber(value: Double(kern)),
        ]
        guard let attrStr = CFAttributedStringCreate(nil, text as CFString, attrs as CFDictionary) else {
            return fontSize * 1.3
        }
        let framesetter = CTFramesetterCreateWithAttributedString(attrStr)
        let size = CTFramesetterSuggestFrameSizeWithConstraints(
            framesetter,
            CFRange(location: 0, length: 0),
            nil,
            CGSize(width: width, height: 600),
            nil
        )
        return size.height
    }

    private static func drawEditorialText(
        ctx: CGContext,
        text: String,
        rect: CGRect,
        fontName: String,
        fontSize: CGFloat,
        color: CGColor,
        alignment: CTTextAlignment,
        kern: CGFloat,
        lineSpacing: CGFloat
    ) {
        let font = CTFontCreateWithName(fontName as CFString, fontSize, nil)

        var alignValue = alignment
        var spacingValue = lineSpacing
        let paragraphStyle: CTParagraphStyle = withUnsafeBytes(of: &alignValue) { alignBuf in
            withUnsafeBytes(of: &spacingValue) { spacingBuf in
                let settings: [CTParagraphStyleSetting] = [
                    CTParagraphStyleSetting(
                        spec: .alignment,
                        valueSize: MemoryLayout<CTTextAlignment>.size,
                        value: alignBuf.baseAddress!
                    ),
                    CTParagraphStyleSetting(
                        spec: .lineSpacingAdjustment,
                        valueSize: MemoryLayout<CGFloat>.size,
                        value: spacingBuf.baseAddress!
                    ),
                ]
                return CTParagraphStyleCreate(settings, settings.count)
            }
        }

        let attrs: [CFString: Any] = [
            kCTFontAttributeName: font,
            kCTForegroundColorAttributeName: color,
            kCTParagraphStyleAttributeName: paragraphStyle,
            kCTKernAttributeName: NSNumber(value: Double(kern)),
        ]
        guard let attrStr = CFAttributedStringCreate(nil, text as CFString, attrs as CFDictionary) else {
            return
        }
        let framesetter = CTFramesetterCreateWithAttributedString(attrStr)
        let path = CGPath(rect: rect, transform: nil)
        let frame = CTFramesetterCreateFrame(framesetter, CFRange(location: 0, length: 0), path, nil)
        ctx.saveGState()
        ctx.textMatrix = .identity
        CTFrameDraw(frame, ctx)
        ctx.restoreGState()
    }

    // MARK: - Formatting Helpers

    private static func buildPageHeaderContext(entries: [Entry]) -> String? {
        var years = Set<String>()
        var cities = Set<String>()
        for e in entries {
            if let raw = e.meta?.captureDateRaw, raw.count >= 4 {
                let y = String(raw.prefix(4))
                if Int(y) != nil { years.insert(y) }
            }
            if let city = e.meta?.city?.trimmingCharacters(in: .whitespacesAndNewlines), !city.isEmpty {
                cities.insert(city)
            }
        }
        var parts: [String] = []
        let sortedYears = years.sorted()
        if let first = sortedYears.first {
            if let last = sortedYears.last, last != first {
                parts.append("\(first) - \(last)")
            } else {
                parts.append(first)
            }
        }
        if let firstCity = cities.sorted().first {
            parts.append(firstCity)
        }
        return parts.isEmpty ? nil : parts.joined(separator: "  ·  ")
    }

    public static func formatHumanDate(_ raw: String?, isEnglish: Bool) -> String? {
        guard let raw = raw?.trimmingCharacters(in: .whitespacesAndNewlines), raw.count >= 4 else {
            return nil
        }
        let datePart = String(raw.prefix(10)).replacingOccurrences(of: ":", with: "-")
        let tokens = datePart.split(separator: "-")
        guard let year = Int(tokens[0]), year >= 1800, year <= 2100 else {
            return nil
        }
        let monthsFR = [
            "janvier", "février", "mars", "avril", "mai", "juin",
            "juillet", "août", "septembre", "octobre", "novembre", "décembre",
        ]
        let monthsEN = [
            "January", "February", "March", "April", "May", "June",
            "July", "August", "September", "October", "November", "December",
        ]

        if tokens.count >= 3,
           let mo = Int(tokens[1]), (1...12).contains(mo),
           let day = Int(tokens[2]), (1...31).contains(day) {
            if isEnglish {
                return "\(monthsEN[mo - 1]) \(day), \(year)"
            } else {
                let dayStr = day == 1 ? "1er" : "\(day)"
                return "\(dayStr) \(monthsFR[mo - 1]) \(year)"
            }
        }
        if tokens.count >= 2, let mo = Int(tokens[1]), (1...12).contains(mo) {
            if isEnglish {
                return "\(monthsEN[mo - 1]) \(year)"
            } else {
                let m = monthsFR[mo - 1]
                let cap = m.prefix(1).uppercased() + m.dropFirst()
                return "\(cap) \(year)"
            }
        }
        return "\(year)"
    }

    private static func formatPlace(_ meta: MediaMetadataSummary?) -> String? {
        guard let meta else { return nil }
        let parts = [meta.sublocation, meta.city, meta.country]
            .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        return parts.isEmpty ? nil : parts.joined(separator: ", ")
    }

    private static func extractUniquePeople(_ meta: MediaMetadataSummary?) -> [String] {
        guard let meta else { return [] }
        var seen = Set<String>()
        var out: [String] = []
        for name in meta.people + meta.faceRegions.map(\.name) {
            let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
            if !clean.isEmpty && seen.insert(clean.lowercased()).inserted {
                out.append(clean)
            }
        }
        return out
    }
}
