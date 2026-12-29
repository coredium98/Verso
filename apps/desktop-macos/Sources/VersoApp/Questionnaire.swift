import Foundation
import VersoMetadata

/// Photos to ask the family about.
struct QuestionnaireRequest: Codable, Sendable {
    var filePaths: [String]
    var page: Bool
    var pdf: Bool
    var folder: String?
    /// The copy made of each photo, by path.
    var pictures: [String: String]?

    private static let pictureSide = 1400

    /// JPEG copies that the core can open. A photo that macOS cannot open has none.
    static func copies(of paths: [String], in folder: URL) -> [String: String] {
        var copies: [String: String] = [:]
        for (index, path) in paths.enumerated() {
            autoreleasepool {
                let copy = folder.appendingPathComponent("\(index).jpg")
                let jpeg = ThumbnailEncoder.createThumbnailJPEG(forFilePath: path, maxPixelSize: pictureSide)
                if let jpeg, (try? jpeg.write(to: copy)) != nil {
                    copies[path] = copy.path
                }
            }
        }
        return copies
    }
}

/// Where the answers of the family are.
struct AnswerSource: Codable, Sendable {
    var filePath: String?
    var text: String?
    var code: String?

    var isMissing: Bool { filePath == nil && text == nil && code == nil }
}
