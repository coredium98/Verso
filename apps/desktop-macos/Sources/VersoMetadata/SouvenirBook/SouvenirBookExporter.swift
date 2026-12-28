import CoreGraphics
import Foundation

/// Makes a printable PDF album from the photos of a family. Everything stays on this Mac.
public enum SouvenirBookExporter {
    /// US Letter, 8.5 x 11 inches.
    private static let pageSize = CGRect(x: 0, y: 0, width: 612, height: 792)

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
        destinationURL: URL,
        core: SharedCore
    ) throws -> SouvenirBookResultDTO {
        let isEnglish = (payload.language ?? "fr").lowercased().hasPrefix("en")
        let reader = MetadataReader(core: core)
        var photos = payload.filePaths
            .filter { FileManager.default.fileExists(atPath: $0) }
            .map { path in
                let details = reader.readAgain([path], allowCloudDownload: false).first
                return BookPhoto(path: path, details: details, isEnglish: isEnglish)
            }
        guard !photos.isEmpty else {
            throw ExportError.emptySelection
        }
        if payload.sortChronologically ?? true {
            photos.sort { $0.sortKey < $1.sortKey }
        }

        let givenTitle = payload.title.trimmingCharacters(in: .whitespacesAndNewlines)
        let title = givenTitle.isEmpty ? "Album Verso" : givenTitle
        let info: [CFString: Any] = [kCGPDFContextTitle: title, kCGPDFContextCreator: "Verso"]
        var pageSize = pageSize
        guard let context = CGContext(destinationURL as CFURL, mediaBox: &pageSize, info as CFDictionary) else {
            throw ExportError.contextCreationFailed(destinationURL.path)
        }
        let canvas = BookCanvas(context: context, theme: .named(payload.theme))
        let addPage = { (draw: (BookCanvas) -> Void) in
            context.beginPDFPage(nil)
            canvas.fill(pageSize, with: \.background)
            draw(canvas)
            context.endPDFPage()
        }

        let cover = BookCover(
            photos: photos,
            title: title,
            subtitle: payload.subtitle?.trimmingCharacters(in: .whitespacesAndNewlines),
            isEnglish: isEnglish
        )
        addPage(cover.draw)
        let groups = split(photos, layout: payload.layout)
        for (index, group) in groups.enumerated() {
            let page = BookPage(photos: group, bookTitle: title, number: index + 2, isEnglish: isEnglish)
            addPage(page.draw)
        }
        context.closePDF()

        return SouvenirBookResultDTO(
            outputPath: destinationURL.path,
            pageCount: groups.count + 1,
            photoCount: photos.count,
            cancelled: false
        )
    }

    /// The photos of each page.
    private static func split(_ photos: [BookPhoto], layout: String) -> [[BookPhoto]] {
        let perPage = switch layout {
        case "twoPerPage": 2
        case "mosaicGrid": 4
        default: 1
        }
        var groups: [[BookPhoto]] = []
        var rest = photos[...]
        while !rest.isEmpty {
            // Five photos make a page of three and one of two: a last page with one photo looks lost.
            let count = perPage == 4 && rest.count == 5 ? 3 : perPage
            groups.append(Array(rest.prefix(count)))
            rest = rest.dropFirst(count)
        }
        return groups
    }

    /// "14 juillet 1985" or "July 14, 1985", from a date as cameras write it.
    public static func formatHumanDate(_ raw: String?, isEnglish: Bool) -> String? {
        guard let raw = raw?.trimmingCharacters(in: .whitespacesAndNewlines), raw.count >= 4 else {
            return nil
        }
        let datePart = String(raw.prefix(10)).replacingOccurrences(of: ":", with: "-")
        let tokens = datePart.split(separator: "-")
        guard let year = tokens.first.flatMap({ Int($0) }), year >= 1800, year <= 2100 else {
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
}
