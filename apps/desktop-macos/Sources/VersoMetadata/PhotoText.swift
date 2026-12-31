import CVersoCore
import Foundation

/// What the lines of text read on a photo say. The shared core knows how cameras print a date.
struct PhotoText: Decodable, Equatable, Sendable {
    var dateIso: String?
    var dateRaw: String?
    /// The lines that say something, for the notes written on the back.
    var story: String?

    static func of(_ lines: [String]) -> PhotoText {
        guard !lines.isEmpty, let request = try? JSONEncoder().encode(lines) else { return PhotoText() }
        let answer = verso_read_photo_text(String(decoding: request, as: UTF8.self))
        defer { verso_string_free(answer) }
        let text = try? JSONDecoder().decode(PhotoText.self, from: Data(String(cString: answer).utf8))
        return text ?? PhotoText()
    }
}
