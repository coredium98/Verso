import Observation
import SwiftUI
import VersoMetadata
import VersoSystem

/// The answers of the family, while a person corrects them. Nothing is written before the person agrees.
@MainActor
@Observable
final class AnswersModel {
    struct Effect: Decodable, Equatable, Sendable {
        /// What Verso understands of the date. Without one, the words go in the story.
        let date: TypedDate?
        /// `nil` when the answers add nothing.
        let patch: MediaMetadataPatch?
    }

    let answers: FamilyAnswers
    var drafts: [AnsweredPhoto.Draft]
    private(set) var effects: [Effect]?
    private(set) var isSaving = false

    @ObservationIgnored private let daemon: DaemonController
    private var reviewed: [AnsweredPhoto.Draft]?

    init(answers: FamilyAnswers, daemon: DaemonController) {
        self.answers = answers
        self.daemon = daemon
        drafts = answers.photos.map(\.draft)
    }

    var hasChanges: Bool { drafts != answers.photos.map(\.draft) }

    /// What to write. Empty while the core reads the last words.
    var edits: [PhotoEdit] {
        guard reviewed == drafts, let effects else { return [] }
        return zip(answers.photos, effects).compactMap { answered, effect in
            effect.patch.map { PhotoEdit(patch: $0, paths: [answered.photo.filePath]) }
        }
    }

    func review() async {
        struct Photo: Encodable, Sendable {
            let photo: MediaMetadataSummary
            let faces: [FaceRegion]
            let draft: AnsweredPhoto.Draft
        }
        let drafts = drafts
        // A person who types does not need an answer for each letter.
        if effects != nil { try? await Task.sleep(for: .milliseconds(200)) }
        guard !Task.isCancelled else { return }
        let photos = zip(answers.photos, drafts).map { Photo(photo: $0.photo, faces: $0.faces, draft: $1) }
        let found: [Effect]? = try? await daemon.folders.ask("reviewAnswers", ["photos": photos])
        guard !Task.isCancelled, let found else { return }
        (effects, reviewed) = (found, drafts)
    }

    /// True when the photos received everything.
    func save(with editor: PhotoEditor) async -> Bool {
        isSaving = true
        defer { isSaving = false }
        return await editor.save(edits) { $0.answersSaved($1) }.isComplete
    }
}

/// Shows the answers beside each photo.
struct AnswersSheet: View {
    @Bindable var model: AnswersModel
    let editor: PhotoEditor
    let text: AppText
    let close: () -> Void
    @State private var asksToDiscard = false

    var body: some View {
        SheetFrame(
            width: 680, confirm: text.saveAnswers(model.edits.count), canConfirm: !model.edits.isEmpty, scrolls: true,
            busy: model.isSaving ? text.savingPhoto : nil, text: text,
            action: {
                Task { if await model.save(with: editor) { close() } }
            },
            close: { if model.hasChanges { asksToDiscard = true } else { close() } }
        ) {
            Form {
                Section {
                    if model.answers.missingCount > 0 {
                        Text(text.missingAnswers(model.answers.missingCount)).foregroundStyle(.secondary)
                    }
                } header: {
                    SheetTitle(title: text.answers(from: model.answers.from), note: text.answersNote)
                }
                ForEach(Array(model.answers.photos.enumerated()), id: \.element.id) { index, answered in
                    Section { AnswerCard(answered: answered, draft: $model.drafts[index], date: date(index), text: text) }
                }
            }
            .formStyle(.grouped)
            .frame(height: 520)
        }
        .task(id: model.drafts) { await model.review() }
        .confirmationDialog(text.discardAnswers, isPresented: $asksToDiscard) {
            Button(text.discard, role: .destructive, action: close)
        }
    }

    private func date(_ index: Int) -> String? {
        guard !model.drafts[index].when.trimmingCharacters(in: .whitespaces).isEmpty, let effects = model.effects else {
            return nil
        }
        return effects[index].date?.displayLabel ?? text.dateInStory
    }
}

/// The answers about one photo.
private struct AnswerCard: View {
    let answered: AnsweredPhoto
    @Binding var draft: AnsweredPhoto.Draft
    /// What Verso understands of the date.
    let date: String?
    let text: AppText

    private var photo: MediaMetadataSummary { answered.photo }

    var body: some View {
        let details = PhotoDescription(photo: photo, text: text)
        HStack {
            PhotoPicture(path: photo.filePath, modified: photo.modifiedAtUnixMs, side: 200, mode: .fit)
                .frame(maxWidth: 200, maxHeight: 150)
                .accessibilityHidden(true)
            Text("\(answered.number). \(photo.filename)").foregroundStyle(.secondary)
        }
        ForEach(Array(answered.faces.enumerated()), id: \.offset) { index, face in
            LabeledContent {
                field(text.unnamedFace(index + 1), $draft.faces[index])
                already(answered.currentNames[index], face.name, $draft.faces[index])
            } label: {
                HStack {
                    PhotoPicture(path: photo.filePath, modified: photo.modifiedAtUnixMs, side: 32, face: face)
                        .frame(width: 32, height: 32)
                        .clipShape(.circle)
                        .accessibilityHidden(true)
                    Text(text.unnamedFace(index + 1))
                }
            }
        }
        LabeledContent(text.otherPeople) { field(text.otherPeople, $draft.others) }
        LabeledContent(text.date) {
            field(text.date, $draft.when)
            already(details.date, answered.when, $draft.when)
            if let date { note(date) }
        }
        LabeledContent(text.place) {
            field(text.place, $draft.place)
            already(details.place, answered.place, $draft.place)
        }
        LabeledContent(text.story) {
            TextField(text.story, text: $draft.story, axis: .vertical).lineLimit(1...5).labelsHidden()
            if let caption = photo.caption?.trimmingCharacters(in: .whitespacesAndNewlines), !caption.isEmpty {
                note(text.addedAfter(caption))
            }
        }
    }

    private func field(_ label: String, _ value: Binding<String>) -> some View {
        TextField(label, text: value).labelsHidden()
    }

    private func note(_ words: String) -> some View {
        Text(words).textStyle(.callout).foregroundStyle(.secondary)
    }

    /// What the photo already says. The answer only replaces it when the person asks.
    @ViewBuilder
    private func already(_ current: String?, _ answer: String, _ value: Binding<String>) -> some View {
        if let current, !current.isEmpty {
            note(text.already(current))
            if !answer.isEmpty, answer != current, value.wrappedValue.isEmpty {
                Button(text.useAnswer(answer)) { value.wrappedValue = answer }.controlSize(.small)
            }
        }
    }
}
