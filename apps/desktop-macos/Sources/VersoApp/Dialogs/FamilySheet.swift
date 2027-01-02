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

/// Asks the family about photos.
struct FamilySheet: View {
    /// Same limits as the shared core. A larger questionnaire does not go through email.
    private static let photosEach = 50
    private static let mostPhotos = 500

    let paths: [String]
    let daemon: DaemonController
    let text: AppText
    let created: (QuestionnaireFiles) -> Void
    let close: () -> Void
    @State private var page = true
    @State private var pdf = true
    @State private var isCreating = false
    @State private var problem: String?

    private var isTooMany: Bool { paths.count > Self.mostPhotos }
    private var partCount: Int { (paths.count + Self.photosEach - 1) / Self.photosEach }

    var body: some View {
        SheetFrame(
            width: 520, confirm: text.createQuestions, canConfirm: !isTooMany && !paths.isEmpty && (page || pdf),
            busy: isCreating ? text.creatingQuestions : nil, text: text, action: create, close: close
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
                if let problem { SheetProblem(message: problem) }
            }
            .formStyle(.grouped)
        }
    }

    private func create() {
        (isCreating, problem) = (true, nil)
        Task {
            defer { isCreating = false }
            do {
                let request = QuestionnaireRequest(filePaths: paths, page: page, pdf: pdf)
                let files = try await daemon.exports.createQuestionnaire(request)
                guard !files.files.isEmpty else { return }
                close()
                created(files)
            } catch {
                problem = text.message(for: error)
            }
        }
    }
}

/// Opens what the family answered: in a file, in a message or on paper.
struct ReceivedAnswersSheet: View {
    let knownPeople: [String]
    let daemon: DaemonController
    let text: AppText
    let review: (FamilyAnswers) -> Void
    let close: () -> Void
    @State private var message = ""
    @State private var made: [MadeQuestionnaire] = []
    @State private var isReading = false
    @State private var problem: String?

    private var hasMessage: Bool { !message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    var body: some View {
        SheetFrame(
            width: 520, confirm: text.readMessage, canConfirm: hasMessage,
            busy: isReading ? text.readingAnswers : nil, text: text,
            action: { read(AnswerSource(text: message)) }, close: close
        ) {
            Form {
                Section {
                    LabeledContent(text.answerFile) { Button(text.openAnswerFile) { read(AnswerSource()) } }
                    TextField(text.answerMessage, text: $message, prompt: Text(text.pasteAnswers), axis: .vertical)
                        .labelsHidden()
                        .lineLimit(3...6)
                    if !made.isEmpty {
                        LabeledContent(text.paperAnswers) {
                            Menu {
                                ForEach(made) { item in
                                    Button(text.questionnaire(item.createdAt, item.photoCount, item.code)) {
                                        read(AnswerSource(code: item.code))
                                    }
                                }
                            } label: {
                                Text(text.chooseQuestionnaire).inMenu()
                            }
                            .fixedSize()
                        }
                    }
                } header: {
                    SheetTitle(title: text.receivedAnswers, note: text.receivedAnswersNote)
                }
                if let problem { SheetProblem(message: problem) }
            }
            .formStyle(.grouped)
        }
        // Without this list, files and messages can still be read.
        .task { made = (try? await daemon.folders.ask("getQuestionnaires", [String: String]())) ?? [] }
    }

    private func read(_ source: AnswerSource) {
        (isReading, problem) = (true, nil)
        Task {
            defer { isReading = false }
            do {
                var source = source
                source.knownPeople = knownPeople
                guard let answers = try await daemon.exports.readQuestionnaire(source) else { return }
                close()
                review(answers)
            } catch {
                problem = text.message(for: error)
            }
        }
    }
}
