import Foundation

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
