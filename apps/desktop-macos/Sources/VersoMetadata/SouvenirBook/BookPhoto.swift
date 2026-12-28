import Foundation

/// A photo of the book, with what its page says about it.
struct BookPhoto {
    let path: String
    let faces: [FaceRegion]
    let year: String?
    let city: String?
    let date: String?
    let place: String?
    let people: [String]
    let caption: String?
    /// Photos without a date come last.
    let sortKey: String

    init(path: String, isEnglish: Bool) {
        let meta = MediaMetadataInspector.inspect(filePath: path, allowCloudDownload: false)
        let rawDate = Self.filled(meta?.captureDateRaw)
        self.path = path
        faces = meta?.faceRegions ?? []
        year = meta?.captureDateRaw.flatMap(Self.year)
        city = Self.filled(meta?.city)
        date = SouvenirBookExporter.formatHumanDate(rawDate, isEnglish: isEnglish)
        place = Self.filled(
            [meta?.sublocation, meta?.city, meta?.country].compactMap(Self.filled).joined(separator: ", ")
        )
        people = Self.uniqueNames((meta?.people ?? []) + faces.map(\.name))
        caption = Self.filled(meta?.caption)
        let filename = URL(fileURLWithPath: path).lastPathComponent.lowercased()
        sortKey = "\(rawDate ?? "9999:99:99")|\(filename)"
    }

    /// The name of the file, for a photo that says nothing else.
    var name: String {
        URL(fileURLWithPath: path).deletingPathExtension().lastPathComponent
    }

    /// Names without repeats. The first spelling stays.
    static func uniqueNames(_ names: [String]) -> [String] {
        var seen = Set<String>()
        return names.compactMap(filled).filter { seen.insert($0.lowercased()).inserted }
    }

    /// "1978", or "1978 - 1985" when the photos cover several years.
    static func yearRange(of photos: [BookPhoto]) -> String? {
        let years = photos.compactMap(\.year)
        guard let first = years.min(), let last = years.max() else { return nil }
        return first == last ? first : "\(first) - \(last)"
    }

    private static func year(of rawDate: String) -> String? {
        let year = String(rawDate.prefix(4))
        return year.count == 4 && Int(year) != nil ? year : nil
    }

    private static func filled(_ text: String?) -> String? {
        guard let trimmed = text?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else {
            return nil
        }
        return trimmed
    }
}
