import Foundation

/// Photos to ask the family about.
struct QuestionnaireRequest: Encodable, Sendable {
    var filePaths: [String]
    var page: Bool
    var pdf: Bool
    var folder: String?
}

/// What the core wrote for the family.
struct QuestionnaireFiles: Decodable, Sendable {
    /// Empty when the person cancelled.
    let files: [String]
    let photoCount: Int
    /// Photos that macOS could not open.
    let skippedCount: Int
}

/// Where the answers of the family are.
struct AnswerSource: Encodable, Sendable {
    var filePath: String?
    var text: String?
    var code: String?
    /// The names that the person already uses.
    var knownPeople: [String] = []

    var isMissing: Bool { filePath == nil && text == nil && code == nil }
}
