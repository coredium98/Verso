import SwiftUI
import VersoMetadata
import VersoSystem

/// What someone answered about one photo of a questionnaire.
struct AnsweredPhoto: Decodable, Identifiable, Sendable {
    /// What to write in the photo. The person corrects it first.
    struct Draft: Codable, Equatable, Sendable {
        /// The names of the faces, in the order of the question.
        var faces: [String]
        var others: String
        var when: String
        var place: String
        var story: String
    }

    let number: Int
    let photo: MediaMetadataSummary
    let faces: [FaceRegion]
    /// The names that the photo already gives to these faces.
    let currentNames: [String]
    let when: String
    let place: String
    let draft: Draft

    var id: Int { number }
}

struct FamilyAnswers: Decodable, Sendable {
    let from: String
    let photos: [AnsweredPhoto]
    /// Answers about photos that are not in the watched folders.
    let missingCount: Int
}

/// A questionnaire that was made before.
private struct MadeQuestionnaire: Decodable, Identifiable, Sendable {
    let code: String
    let createdAt: String
    let photoCount: Int
    var id: String { code }
}

/// Asks the family about photos, then opens what they answered.
struct FamilySheet: View {
    /// Same limits as the shared core. A larger questionnaire does not go through email.
    private static let photosEach = 50
    private static let mostPhotos = 500

    private enum Work {
        case creating
        case reading
    }

    let paths: [String]
    let knownPeople: [String]
    let daemon: DaemonController
    let text: AppText
    let created: (QuestionnaireFiles) -> Void
    let review: (FamilyAnswers) -> Void
    let close: () -> Void
    @State private var page = true
    @State private var pdf = true
    @State private var message = ""
    @State private var made: [MadeQuestionnaire] = []
    @State private var work: Work?
    @State private var problem: String?

    private var isTooMany: Bool { paths.count > Self.mostPhotos }
    private var partCount: Int { (paths.count + Self.photosEach - 1) / Self.photosEach }

    var body: some View {
        SheetFrame(
            width: 520, confirm: text.createQuestions, canConfirm: !isTooMany && !paths.isEmpty && (page || pdf),
            busy: work.map { $0 == .creating ? text.creatingQuestions : text.readingAnswers }, text: text,
            action: create, close: close
        ) {
            Form {
                Section {
                    Toggle(isOn: $page) {
                        Text(text.questionPage)
                        Text(text.questionPageNote)
                    }
                    Toggle(isOn: $pdf) {
                        Text(text.questionPDF)
                        Text(text.questionPDFNote)
                    }
                } header: {
                    SheetTitle(title: text.familyTitle(paths.count), note: text.familyNote)
                } footer: {
                    if isTooMany {
                        Text(text.tooManyQuestions(Self.mostPhotos)).foregroundStyle(.red)
                    } else if partCount > 1 {
                        Text(text.questionParts(partCount, Self.photosEach)).foregroundStyle(.secondary)
                    }
                }
                Section(text.receivedAnswers) {
                    LabeledContent(text.answerFile) { Button(text.openAnswerFile) { read(AnswerSource()) } }
                    VStack(alignment: .leading) {
                        TextField(text.answerMessage, text: $message, prompt: Text(text.pasteAnswers), axis: .vertical)
                            .labelsHidden()
                            .lineLimit(2...5)
                        Button(text.readMessage) { read(AnswerSource(text: message)) }
                            .disabled(message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                    if !made.isEmpty {
                        LabeledContent(text.paperAnswers) {
                            Menu(text.chooseQuestionnaire) {
                                ForEach(made) { item in
                                    Button(text.questionnaire(item.createdAt, item.photoCount, item.code)) {
                                        read(AnswerSource(code: item.code))
                                    }
                                }
                            }
                            .fixedSize()
                        }
                    }
                }
                if let problem { SheetProblem(message: problem) }
            }
            .formStyle(.grouped)
        }
        // Without this list, files and messages can still be read.
        .task { made = (try? await daemon.folders.ask("getQuestionnaires", [String: String]())) ?? [] }
    }

    private func run(_ kind: Work, _ action: @escaping () async throws -> Void) {
        (work, problem) = (kind, nil)
        Task {
            defer { work = nil }
            do { try await action() } catch { problem = text.message(for: error) }
        }
    }

    private func create() {
        run(.creating) {
            let request = QuestionnaireRequest(filePaths: paths, page: page, pdf: pdf)
            let files = try await daemon.exports.createQuestionnaire(request)
            guard !files.files.isEmpty else { return }
            close()
            created(files)
        }
    }

    private func read(_ source: AnswerSource) {
        run(.reading) {
            var source = source
            source.knownPeople = knownPeople
            guard let answers = try await daemon.exports.readQuestionnaire(source) else { return }
            close()
            review(answers)
        }
    }
}
