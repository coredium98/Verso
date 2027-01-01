import SwiftUI
import VersoMetadata

/// Photos that look the same, side by side. Nothing goes away before the person chose.
struct DuplicatesSheet: View {
    let group: DuplicateGroup
    let overview: FolderOverviewModel
    let text: AppText
    let trash: ([String]) async -> Void
    @State private var kept: Set<String>
    @State private var isWorking = false
    @Environment(\.dismiss) private var dismiss

    init(
        group: DuplicateGroup, overview: FolderOverviewModel, text: AppText,
        trash: @escaping ([String]) async -> Void
    ) {
        self.group = group
        self.overview = overview
        self.text = text
        self.trash = trash
        _kept = State(initialValue: Set(group.members.filter(\.isRecommendedMaster).map(\.filePath)))
    }

    private var isPair: Bool { group.members.count == 2 }
    /// Every copy has the same top, whatever is written under it.
    private var columns: [GridItem] {
        Array(repeating: GridItem(.flexible(), spacing: 16, alignment: .top), count: isPair ? 2 : 3)
    }

    private var others: [String] { group.members.map(\.filePath).filter { !kept.contains($0) } }

    var body: some View {
        SheetFrame(
            width: 680, confirm: text.trashOthers(others.count), canConfirm: !kept.isEmpty && !others.isEmpty,
            scrolls: true, busy: isWorking ? text.movingFiles : nil, text: text, action: confirm,
            close: { dismiss() }
        ) {
            VStack(alignment: .leading, spacing: 12) {
                SheetTitle(title: text.keepTitle, note: text.keepNote).font(.headline)
                ScrollView {
                    LazyVGrid(columns: columns, spacing: 16) {
                        ForEach(group.members, content: card)
                    }
                    .padding(.vertical, 2)
                }
                .frame(height: isPair ? 300 : group.members.count > columns.count ? 440 : 250)
                if !lost.isEmpty {
                    Label(text.onlyInTrashed(lost), symbol: .exclamationmarkTriangleFill)
                        .font(.callout)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding([.horizontal, .top])
            .padding(.bottom, 12)
        }
    }

    private func card(_ photo: DuplicateGroup.Member) -> some View {
        let keeps = Binding(
            get: { kept.contains(photo.filePath) },
            set: { if $0 { kept.insert(photo.filePath) } else { kept.remove(photo.filePath) } }
        )
        return VStack(alignment: .leading, spacing: 6) {
            PhotoPicture(path: photo.filePath, modified: photo.modifiedAtUnixMs, side: 280, mode: .fit)
                .frame(maxWidth: .infinity)
                .frame(height: isPair ? 200 : 130)
                .opacity(keeps.wrappedValue ? 1 : 0.45)
                .accessibilityHidden(true)
            Toggle(isOn: keeps) {
                Text(photo.filename).lineLimit(1).truncationMode(.middle)
            }
            .accessibilityLabel("\(text.keep), \(photo.filename)")
            Group {
                if photo.isRecommendedMaster { Label(text.bestOriginal, symbol: .checkmarkCircleFill) }
                Text(text.details(of: photo))
                let known = details(photo.filePath)
                if !known.isEmpty { Text(known.joined(separator: " · ")) }
            }
            .font(.callout)
            .foregroundStyle(.secondary)
            .lineLimit(2)
        }
    }

    /// What a person wrote in the photo.
    private func details(_ path: String) -> [String] {
        guard let photo = overview.browser.photo(path) else { return [] }
        let description = PhotoDescription(photo: photo, text: text)
        let people = Set(photo.people + photo.faceRegions.map(\.name)).sorted()
        return ([description.date, description.shortPlace] + people + [photo.caption])
            .compactMap { $0 }.filter { !$0.isEmpty }
    }

    /// What none of the photos that stay says.
    private var lost: [String] {
        let stays = Set(kept.flatMap(details))
        var seen = Set<String>()
        return kept.isEmpty ? [] : others.flatMap(details).filter { !stays.contains($0) && seen.insert($0).inserted }
    }

    private func confirm() {
        isWorking = true
        Task {
            await trash(others)
            dismiss()
        }
    }
}
