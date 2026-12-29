import Foundation
import Testing
@testable import VersoApp

@MainActor
struct QuestionnaireTests {
    @Test("Asks about a photo that only macOS opens, then reads the answers")
    func asksAndReads() async throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("verso-family-\(UUID().uuidString)")
        let folder = base.appendingPathComponent("Sent")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: base) }
        let photo = base.appendingPathComponent("a.heic")
        try TestPicture.write(TestPicture.grid(cell: 32), to: photo, type: "public.heic")
        let daemon = DaemonController(directory: base.appendingPathComponent("Support"))
        defer { daemon.shutdown() }

        let request = QuestionnaireRequest(filePaths: [photo.path], page: true, pdf: true, folder: folder.path)
        let made = try await daemon.exports.createQuestionnaire(request)
        #expect(made.text.contains("\"photoCount\":1"))
        let files = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
        #expect(Set(files.map(\.pathExtension)) == ["html", "pdf"])

        let name = try #require(files.first).deletingPathExtension().lastPathComponent
        let code = try #require(name.split(separator: " ").last)
        let answers = AnswerSource(text: "Photo 1\nQuand : 1962\nCode : \(code)")
        let read = try await daemon.exports.readQuestionnaire(answers)
        #expect(read.text.contains("\"when\":\"1962\""))
    }
}
