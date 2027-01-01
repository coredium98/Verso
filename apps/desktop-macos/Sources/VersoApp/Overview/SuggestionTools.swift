import SwiftUI
import VersoMetadata

/// The dates, places and captions that Verso proposes, to accept or to refuse.
struct SuggestionRows: View {
    let todo: FolderTodo
    let overview: FolderOverviewModel
    let text: AppText
    let quickLook: (String) -> Void

    private static let mostDates = 6
    private static let mostPlaces = 4
    private static let mostCaptions = 4

    var body: some View {
        let found = todo.suggestions
        LabeledContent {
            if todo.safeCount > 0 {
                Button(text.applySafe(todo.safeCount), action: overview.applySafe).disabled(overview.isBusy)
            }
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(text.suggestionsNote)
                if todo.safeCount > 0, !overview.safeFaces.isEmpty { Text(text.safeFaces(overview.safeFaces.count)) }
            }
            .foregroundStyle(.secondary)
        }
        ForEach(found.dates.prefix(Self.mostDates)) { group in
            row(
                group.filePaths, group.date.displayLabel,
                [text.groupTitle(group), text.source(of: group.date)], group.edit, group.dismissKeys
            )
        }
        rest(found.dates.count - Self.mostDates)
        ForEach(found.places.prefix(Self.mostPlaces)) { group in
            row(
                group.filePaths, group.place.suggestion.label,
                [text.sameRoll(group.roll, as: group.evidence), text.sure(group.confidence)], group.edit, group.dismissKeys
            )
        }
        rest(found.places.count - Self.mostPlaces)
        if !found.captions.isEmpty {
            ReviewRow(
                paths: found.captions.map(\.filePath), title: text.captions,
                notes: found.captions.prefix(Self.mostCaptions).map { text.quoted($0.caption) }
                    + (found.captions.count > Self.mostCaptions ? [text.more(found.captions.count - Self.mostCaptions)] : []),
                overview: overview, quickLook: quickLook,
                answer: .init(title: text.accept(found.captions.count)) {
                    overview.apply(found.captions.map(\.edit)) { $0.savedNotice($1) }
                },
                others: [.init(title: text.dismiss) { overview.dismiss(found.captions.map(\.dismissKey)) }]
            )
        }
    }

    private func row(
        _ paths: [String], _ title: String, _ notes: [String], _ edit: PhotoEdit, _ keys: [String]
    ) -> some View {
        ReviewRow(
            paths: paths, title: title, notes: notes, overview: overview, quickLook: quickLook,
            answer: .init(title: text.accept(paths.count)) { overview.apply([edit]) { $0.savedNotice($1) } },
            others: [.init(title: text.dismiss) { overview.dismiss(keys) }]
        )
    }

    @ViewBuilder private func rest(_ count: Int) -> some View {
        if count > 0 { Text(text.more(count)).foregroundStyle(.secondary) }
    }
}

/// The photos to turn, and those whose colors have faded.
struct RetouchRows: View {
    let todo: FolderTodo
    let overview: FolderOverviewModel
    let text: AppText
    let quickLook: (String) -> Void

    var body: some View {
        ForEach(todo.rotations) { group in
            ReviewRow(
                paths: group.filePaths, title: text.turn(group.degrees), notes: [text.photoCount(group.filePaths.count)],
                overview: overview, quickLook: quickLook,
                answer: .init(title: text.rotatePhotos(group.filePaths.count)) { overview.rotate(group) },
                others: [.init(title: text.dismiss) { overview.dismiss(group.filePaths.map { "rotation:\($0)" }) }]
            )
        }
        if let first = todo.faded.first {
            ReviewRow(
                paths: todo.faded.map(\.filePath), title: text.cast(first.cast),
                notes: [text.photoCount(todo.faded.count), text.copiesNote], overview: overview, quickLook: quickLook,
                answer: .init(title: text.restoreCopies(todo.faded.count)) { overview.restore(todo.faded) },
                others: [.init(title: text.dismiss) { overview.keepColors(todo.faded) }]
            )
            if let (done, all) = overview.restored {
                ProgressView(value: Double(done), total: Double(all)) { Text(text.restoring(done, of: all)) }
            }
        }
    }
}
