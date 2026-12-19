import CoreGraphics
import CoreText
import Foundation
import ImageIO
import VersoCore

public struct SouvenirBookPayloadDTO: Codable, Sendable {
    public let filePaths: [String]
    public let title: String
    public let subtitle: String?
    public let layout: String // "onePerPage" | "twoPerPage"
    public let outputPath: String?

    public init(
        filePaths: [String],
        title: String,
        subtitle: String? = nil,
        layout: String = "onePerPage",
        outputPath: String? = nil
    ) {
        self.filePaths = filePaths
        self.title = title
        self.subtitle = subtitle
        self.layout = layout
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

/// 100% local print-ready PDF family souvenir book generator using CoreGraphics + CoreText (zero external dependencies).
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

    public static func exportPDF(
        payload: SouvenirBookPayloadDTO,
        destinationURL: URL
    ) throws -> SouvenirBookResultDTO {
        let localPaths = payload.filePaths.filter { FileManager.default.fileExists(atPath: $0) }
        guard !localPaths.isEmpty else {
            throw ExportError.emptySelection
        }

        let entries: [(path: String, meta: MediaMetadataSummary?)] = localPaths.map { path in
            (path, MediaMetadataInspector.inspect(filePath: path, allowCloudDownload: false))
        }

        var mediaBox = CGRect(x: 0, y: 0, width: 612, height: 792) // US Letter (8.5 x 11 in)
        let pdfInfo: [CFString: Any] = [
            kCGPDFContextTitle: payload.title,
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

        // Page 1: Archival Warm Matte Paper Cover
        ctx.beginPDFPage(nil)
        pageCount += 1
        drawWarmPaperBackground(ctx: ctx, rect: mediaBox)

        // Subtle safelight rose accent rule
        ctx.setFillColor(red: 0.78, green: 0.11, blue: 0.38, alpha: 1.0)
        ctx.fill(CGRect(x: 72, y: 540, width: 64, height: 3))

        drawWrappedText(
            ctx: ctx,
            text: payload.title.isEmpty ? "Album Verso" : payload.title,
            rect: CGRect(x: 72, y: 420, width: 468, height: 108),
            fontName: "Helvetica-Bold",
            fontSize: 32,
            color: CGColor(red: 0.11, green: 0.11, blue: 0.13, alpha: 1.0)
        )

        var subtitleParts: [String] = []
        if let sub = payload.subtitle?.trimmingCharacters(in: .whitespacesAndNewlines), !sub.isEmpty {
            subtitleParts.append(sub)
        }
        if let dr = dateRange {
            subtitleParts.append(dr)
        }
        subtitleParts.append("\(entries.count) photo(s)")
        drawWrappedText(
            ctx: ctx,
            text: subtitleParts.joined(separator: "  ·  "),
            rect: CGRect(x: 72, y: 372, width: 468, height: 36),
            fontName: "Helvetica",
            fontSize: 15,
            color: CGColor(red: 0.34, green: 0.36, blue: 0.40, alpha: 1.0)
        )

        if !peopleOrdered.isEmpty {
            let peopleList = peopleOrdered.prefix(24).joined(separator: ", ")
            drawWrappedText(
                ctx: ctx,
                text: peopleList,
                rect: CGRect(x: 72, y: 180, width: 468, height: 150),
                fontName: "Helvetica",
                fontSize: 12,
                color: CGColor(red: 0.42, green: 0.44, blue: 0.48, alpha: 1.0)
            )
        }

        // Cover lead thumbnail preview if available
        if let leadPath = entries.first?.path,
           let leadCG = FaceDetector.decodeUprightCGImage(inFilePath: leadPath, maxPixelSize: 1200) {
            drawFittedPhoto(
                ctx: ctx,
                image: leadCG,
                box: CGRect(x: 72, y: 576, width: 220, height: 150)
            )
        }

        drawWrappedText(
            ctx: ctx,
            text: "Verso · Archive locale",
            rect: CGRect(x: 72, y: 44, width: 468, height: 22),
            fontName: "Helvetica",
            fontSize: 10,
            color: CGColor(red: 0.52, green: 0.54, blue: 0.58, alpha: 1.0)
        )
        ctx.endPDFPage()

        // Photo Spreads
        let perPage = payload.layout == "twoPerPage" ? 2 : 1
        var idx = 0
        while idx < entries.count {
            ctx.beginPDFPage(nil)
            pageCount += 1
            drawWarmPaperBackground(ctx: ctx, rect: mediaBox)

            let sliceEnd = min(idx + perPage, entries.count)
            let slice = Array(entries[idx..<sliceEnd])

            if perPage == 1, let entry = slice.first {
                drawPhotoSlot(
                    ctx: ctx,
                    path: entry.path,
                    meta: entry.meta,
                    photoBox: CGRect(x: 54, y: 248, width: 504, height: 486),
                    captionBox: CGRect(x: 54, y: 66, width: 504, height: 164)
                )
            } else {
                for (slotIdx, entry) in slice.enumerated() {
                    let yOffset: CGFloat = slotIdx == 0 ? 414 : 62
                    drawPhotoSlot(
                        ctx: ctx,
                        path: entry.path,
                        meta: entry.meta,
                        photoBox: CGRect(x: 54, y: yOffset + 96, width: 504, height: 236),
                        captionBox: CGRect(x: 54, y: yOffset, width: 504, height: 86)
                    )
                }
            }

            drawWrappedText(
                ctx: ctx,
                text: "\(pageCount)",
                rect: CGRect(x: 520, y: 26, width: 48, height: 18),
                fontName: "Helvetica",
                fontSize: 10,
                color: CGColor(red: 0.50, green: 0.52, blue: 0.56, alpha: 1.0)
            )
            ctx.endPDFPage()
            idx = sliceEnd
        }

        ctx.closePDF()

        return SouvenirBookResultDTO(
            outputPath: destinationURL.path,
            pageCount: pageCount,
            photoCount: entries.count,
            cancelled: false
        )
    }

    private static func drawWarmPaperBackground(ctx: CGContext, rect: CGRect) {
        ctx.setFillColor(red: 0.980, green: 0.973, blue: 0.961, alpha: 1.0)
        ctx.fill(rect)
    }

    private static func drawPhotoSlot(
        ctx: CGContext,
        path: String,
        meta: MediaMetadataSummary?,
        photoBox: CGRect,
        captionBox: CGRect
    ) {
        if let cg = FaceDetector.decodeUprightCGImage(inFilePath: path, maxPixelSize: 1600) {
            drawFittedPhoto(ctx: ctx, image: cg, box: photoBox)
        }

        let filename = URL(fileURLWithPath: path).lastPathComponent
        var headerParts: [String] = []
        if let rawDate = meta?.captureDateRaw, rawDate.count >= 4 {
            let formattedDate = String(rawDate.prefix(10)).replacingOccurrences(of: ":", with: "-")
            headerParts.append(formattedDate)
        }
        if let place = formatPlace(meta) {
            headerParts.append(place)
        }
        let headerLine = headerParts.isEmpty ? filename : headerParts.joined(separator: "  ·  ")

        let topY = captionBox.maxY - 22
        drawWrappedText(
            ctx: ctx,
            text: headerLine,
            rect: CGRect(x: captionBox.minX, y: topY, width: captionBox.width, height: 22),
            fontName: "Helvetica-Bold",
            fontSize: 12,
            color: CGColor(red: 0.13, green: 0.14, blue: 0.16, alpha: 1.0)
        )

        var detailLines: [String] = []
        if let meta {
            var seen = Set<String>()
            let people = (meta.people + meta.faceRegions.map(\.name))
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty && seen.insert($0.lowercased()).inserted }
            if !people.isEmpty {
                detailLines.append(people.joined(separator: ", "))
            }
            if let cap = meta.caption?.trimmingCharacters(in: .whitespacesAndNewlines), !cap.isEmpty {
                detailLines.append(cap)
            }
        }
        if !detailLines.isEmpty {
            drawWrappedText(
                ctx: ctx,
                text: detailLines.joined(separator: "\n"),
                rect: CGRect(
                    x: captionBox.minX,
                    y: captionBox.minY,
                    width: captionBox.width,
                    height: max(20, captionBox.height - 26)
                ),
                fontName: "Helvetica",
                fontSize: 10.5,
                color: CGColor(red: 0.30, green: 0.32, blue: 0.36, alpha: 1.0)
            )
        }
    }

    private static func drawFittedPhoto(ctx: CGContext, image: CGImage, box: CGRect) {
        let iw = CGFloat(max(1, image.width))
        let ih = CGFloat(max(1, image.height))
        let scale = min(box.width / iw, box.height / ih)
        let drawW = iw * scale
        let drawH = ih * scale
        let drawRect = CGRect(
            x: box.minX + (box.width - drawW) / 2.0,
            y: box.minY + (box.height - drawH) / 2.0,
            width: drawW,
            height: drawH
        )

        // Crisp subtle archival matte border
        ctx.saveGState()
        ctx.setFillColor(red: 1.0, green: 1.0, blue: 1.0, alpha: 1.0)
        ctx.fill(drawRect.insetBy(dx: -4, dy: -4))
        ctx.setStrokeColor(red: 0.86, green: 0.84, blue: 0.80, alpha: 1.0)
        ctx.setLineWidth(0.75)
        ctx.stroke(drawRect.insetBy(dx: -4, dy: -4))
        ctx.interpolationQuality = .high
        ctx.draw(image, in: drawRect)
        ctx.restoreGState()
    }

    private static func drawWrappedText(
        ctx: CGContext,
        text: String,
        rect: CGRect,
        fontName: String,
        fontSize: CGFloat,
        color: CGColor
    ) {
        let font = CTFontCreateWithName(fontName as CFString, fontSize, nil)
        let attrs: [CFString: Any] = [
            kCTFontAttributeName: font,
            kCTForegroundColorAttributeName: color,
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

    private static func formatPlace(_ meta: MediaMetadataSummary?) -> String? {
        guard let meta else { return nil }
        let parts = [meta.sublocation, meta.city, meta.country]
            .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        return parts.isEmpty ? nil : parts.joined(separator: ", ")
    }
}
