import Foundation

/// Photos to ask the family about.
struct QuestionnaireRequest: Codable, Sendable {
    var filePaths: [String]
    var page: Bool
    var pdf: Bool
    var folder: String?
}

/// Where the answers of the family are.
struct AnswerSource: Codable, Sendable {
    var filePath: String?
    var text: String?
    var code: String?

    var isMissing: Bool { filePath == nil && text == nil && code == nil }
}
