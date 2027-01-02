import Observation
import SwiftUI
import VersoMetadata

/// What the person decides before copies are merged. The shared core says what each choice would do.
@MainActor
@Observable
final class MergeReview {
    let groups: [DuplicateGroup]
    private(set) var kept: Set<String>
    private(set) var answers: [String: [WrittenDetail]] = [:]
    /// What the person said about a group: merge it, or leave it as it is.
    private var included: [String: Bool] = [:]
    private(set) var problem: String?
    /// By choice: the answer to an earlier one never takes the place of the next.
    private var plans: [CopiesToMerge: MergePlan] = [:]
    /// The last plan of the same photos, whatever the answers.
    private var latest: [CopiesToMerge: MergePlan] = [:]
    @ObservationIgnored private let plan: ([CopiesToMerge]) async throws -> [MergePlan]

    init(groups: [DuplicateGroup], plan: @escaping ([CopiesToMerge]) async throws -> [MergePlan]) {
        self.groups = groups
        self.plan = plan
        kept = Set(groups.flatMap(\.members).filter(\.isRecommendedMaster).map(\.filePath))
    }

    func copies(of group: DuplicateGroup) -> CopiesToMerge {
        let paths = group.members.map(\.filePath)
        return CopiesToMerge(
            keep: paths.filter(kept.contains), leave: paths.filter { !kept.contains($0) },
            answers: answers[group.id] ?? []
        )
    }

    /// What to show. Not known while the photos are read for the first time. While an answer is worked
    /// out, the questions stay on screen: the next click is never lost.
    func plan(of group: DuplicateGroup) -> MergePlan? {
        let copies = copies(of: group)
        return plans[copies] ?? latest[copies.withoutAnswers]
    }

    var unknown: [CopiesToMerge] { groups.map(copies).filter { plans[$0] == nil } }

    func read() async {
        let asked = unknown
        guard !asked.isEmpty else { return }
        do {
            let found = try await plan(asked)
            plans.merge(zip(asked, found)) { $1 }
            latest.merge(zip(asked.map(\.withoutAnswers), found)) { $1 }
        } catch is CancellationError {
        } catch {
            problem = error.localizedDescription
        }
    }

    /// The groups that can be merged now.
    var ready: [CopiesToMerge] {
        groups.filter { isIncluded($0) && plans[copies(of: $0)]?.isReady == true }.map(copies)
    }

    func keep(_ path: String, _ isKept: Bool) {
        if isKept { kept.insert(path) } else { kept.remove(path) }
    }

    func include(_ group: DuplicateGroup, _ isIncluded: Bool) {
        included[group.id] = isIncluded
    }

    /// Photos that may be different only leave when the person says so.
    func isIncluded(_ group: DuplicateGroup) -> Bool {
        groups.count == 1 || included[group.id] ?? (plan(of: group)?.mayDiffer != true)
    }

    func answer(_ question: [WrittenDetail], with choice: WrittenDetail, in group: DuplicateGroup) {
        answers[group.id] = (answers[group.id] ?? []).filter { !question.contains($0) } + [choice]
    }
}

/// One photo of each group stays and receives what the others say. Nothing is done before the person
/// confirms.
struct MergeSheet: View {
    let text: AppText
    /// False when it did not work.
    let merge: ([CopiesToMerge]) async -> Bool
    @State private var review: MergeReview
    @State private var isWorking = false
    @Environment(\.dismiss) private var dismiss

    init(
        groups: [DuplicateGroup], text: AppText, plan: @escaping ([CopiesToMerge]) async throws -> [MergePlan],
        merge: @escaping ([CopiesToMerge]) async -> Bool
    ) {
        self.text = text
        self.merge = merge
        _review = State(initialValue: MergeReview(groups: groups, plan: plan))
    }

    var body: some View {
        let ready = review.ready
        SheetFrame(
            width: 680,
            confirm: review.groups.count == 1 || ready.isEmpty ? text.merge : text.mergeGroups(ready.count),
            canConfirm: !ready.isEmpty, scrolls: true, busy: isWorking ? text.merging : nil, text: text,
            action: { confirm(ready) }, close: { dismiss() }
        ) {
            VStack(alignment: .leading, spacing: 0) {
                SheetTitle(title: text.mergeTitle, note: text.mergeNote)
                    .textStyle(.headline)
                    .padding([.horizontal, .top])
                    .padding(.bottom, 12)
                if review.groups.count == 1, let group = review.groups.first {
                    OneGroup(group: group, review: review, text: text)
                } else {
                    SeveralGroups(review: review, text: text)
                }
                if let problem = review.problem {
                    Label(problem, symbol: .exclamationmarkTriangleFill).textStyle(.callout).padding()
                }
            }
        }
        .task(id: review.unknown) { await review.read() }
    }

    private func confirm(_ copies: [CopiesToMerge]) {
        isWorking = true
        Task {
            // After a failure, the choices stay on the screen.
            if await merge(copies) { dismiss() } else { isWorking = false }
        }
    }
}

/// The photos side by side. The person can keep another one, or several.
private struct OneGroup: View {
    @Environment(\.accessibilityReduceMotion) private var reducesMotion
    let group: DuplicateGroup
    let review: MergeReview
    let text: AppText

    private var isPair: Bool { group.members.count == 2 }
    /// Every copy has the same top, whatever is written under it.
    private var columns: [GridItem] {
        Array(repeating: GridItem(.flexible(), spacing: 16, alignment: .top), count: isPair ? 2 : 3)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ScrollView {
                LazyVGrid(columns: columns, spacing: 16) {
                    ForEach(group.members, content: card)
                }
                .padding(.vertical, 2)
            }
            .frame(height: isPair ? 300 : group.members.count > columns.count ? 420 : 250)
            MergeResult(group: group, review: review, text: text)
        }
        .padding(.horizontal)
        .padding(.bottom, 12)
    }

    private func card(_ photo: DuplicateGroup.Member) -> some View {
        let keeps = Binding { review.kept.contains(photo.filePath) } set: { review.keep(photo.filePath, $0) }
        return VStack(alignment: .leading, spacing: 6) {
            EnlargeButton(photo: photo, group: group, text: text) {
                PhotoPicture(path: photo.filePath, modified: photo.modifiedAtUnixMs, side: 280, mode: .fit)
                    .frame(maxWidth: .infinity)
                    .frame(height: isPair ? 200 : 130)
            }
            .opacity(keeps.wrappedValue ? 1 : 0.45)
            .animation(reducesMotion ? nil : .easeOut(duration: 0.15), value: keeps.wrappedValue)
            Toggle(isOn: keeps) {
                Text(photo.filename).lineLimit(1).truncationMode(.middle)
            }
            .accessibilityLabel(text.keep(photo.filename))
            Group {
                if photo.isRecommendedMaster { Label(text.bestOriginal, symbol: .checkmarkCircleFill) }
                Text(text.details(of: photo))
                if !photo.details.isEmpty { Text(text.list(photo.details)) }
            }
            .textStyle(.callout)
            .foregroundStyle(.secondary)
            .lineLimit(2)
        }
    }
}

/// One row for each group. All of them are merged, except those that the person takes out.
private struct SeveralGroups: View {
    let review: MergeReview
    let text: AppText
    private static let mostPictures = 3

    var body: some View {
        Form {
            ForEach(review.groups) { group in
                Section { row(group) }
            }
        }
        .formStyle(.grouped)
        .frame(height: review.groups.count > 2 ? 460 : 330)
    }

    private func row(_ group: DuplicateGroup) -> some View {
        let isIncluded = Binding { review.isIncluded(group) } set: { review.include(group, $0) }
        let stays = group.members.filter { review.kept.contains($0.filePath) }
        let pictures = stays + group.members.filter { !review.kept.contains($0.filePath) }
        let name = stays.first?.filename ?? ""
        return HStack(alignment: .top, spacing: 12) {
            Toggle(text.mergeGroup(name), isOn: isIncluded)
                .toggleStyle(.checkbox)
                .labelsHidden()
            HStack(spacing: 4) {
                ForEach(pictures.prefix(Self.mostPictures)) { photo in
                    EnlargeButton(photo: photo, group: group, text: text) {
                        PhotoPicture(path: photo.filePath, modified: photo.modifiedAtUnixMs, side: 72)
                            .frame(width: 72, height: 72)
                            .clipShape(.rect(cornerRadius: 5))
                    }
                    .opacity(review.kept.contains(photo.filePath) || !isIncluded.wrappedValue ? 1 : 0.45)
                }
                if pictures.count > Self.mostPictures {
                    Text("+\(pictures.count - Self.mostPictures)").foregroundStyle(.secondary)
                }
            }
            .frame(width: 250, alignment: .leading)
            VStack(alignment: .leading, spacing: 6) {
                Text(isIncluded.wrappedValue ? text.keep(name) : name)
                    .fontWeight(.medium).lineLimit(1).truncationMode(.middle)
                if isIncluded.wrappedValue {
                    MergeResult(group: group, review: review, text: text)
                } else if review.plan(of: group)?.mayDiffer == true {
                    MayDiffer(text: text)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// A click shows the photo in Quick Look, and the arrows go to its copies.
private struct EnlargeButton<Picture: View>: View {
    let photo: DuplicateGroup.Member
    let group: DuplicateGroup
    let text: AppText
    @ViewBuilder let picture: Picture

    var body: some View {
        Button {
            QuickLookController.shared.compare(group.members.map(\.filePath), from: photo.filePath)
        } label: {
            picture.contentShape(.rect)
        }
        .buttonStyle(.plain)
        .help(text.enlarge(photo.filename))
        .accessibilityLabel(text.enlarge(photo.filename))
    }
}

private struct MayDiffer: View {
    let text: AppText

    var body: some View {
        Label(text.mayDiffer, symbol: .exclamationmarkTriangleFill)
            .textStyle(.callout)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// What the photo that stays receives, and what the person must decide first.
private struct MergeResult: View {
    let group: DuplicateGroup
    let review: MergeReview
    let text: AppText

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let plan = review.plan(of: group) {
                if plan.mayDiffer { MayDiffer(text: text) }
                if plan.isExact { Label(text.exactCopy, symbol: .checkmarkCircleFill) }
                ForEach(plan.questions, id: \.self, content: question)
                if !plan.added.isEmpty {
                    Text(text.receives(plan.added))
                } else if plan.isReady {
                    Text(text.nothingToReceive).foregroundStyle(.secondary)
                }
                if !plan.lost.isEmpty {
                    Label(text.cannotStay(plan.lost), symbol: .exclamationmarkTriangleFill)
                }
                if !plan.unread.isEmpty {
                    Label(text.copiesNotRead(plan.unread), symbol: .exclamationmarkTriangleFill)
                }
            } else {
                Text(text.readingPhotos).foregroundStyle(.secondary)
            }
        }
        .textStyle(.callout)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func question(_ choices: [WrittenDetail]) -> some View {
        let answer = Binding<WrittenDetail?> {
            review.answers[group.id]?.first(where: choices.contains)
        } set: {
            if let choice = $0 { review.answer(choices, with: choice, in: group) }
        }
        return Picker(selection: answer) {
            ForEach(choices, id: \.self) { Text(text.written($0)).tag(WrittenDetail?.some($0)) }
        } label: {
            Text(choices.first?.kind == .date ? text.whichDate : text.whichPlace).fontWeight(.medium)
        }
        .pickerStyle(.radioGroup)
    }
}
