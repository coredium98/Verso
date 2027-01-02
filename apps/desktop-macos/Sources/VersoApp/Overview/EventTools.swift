import SwiftUI
import VersoMetadata

/// Photos that seem to come from the same event, to put together with one date and one place.
struct EventRows: View {
    let events: [PhotoEvent]
    let overview: FolderOverviewModel
    let text: AppText
    let quickLook: (String) -> Void

    private static let most = 6

    var body: some View {
        Text(text.sameEventsNote).foregroundStyle(.secondary)
        ForEach(events.prefix(Self.most)) { event in
            let count = text.photoCount(event.filePaths.count)
            ReviewRow(
                paths: event.filePaths,
                title: event.name.flatMap { $0.isEmpty ? nil : $0 } ?? count,
                notes: [
                    event.isConfirmed
                        ? text.confirmedEvent(event.place?.missing.count ?? 0)
                        : [count, text.clues(event.clues)].filter { !$0.isEmpty }.joined(separator: " · "),
                ],
                overview: overview, quickLook: quickLook,
                answer: .init(title: event.isConfirmed ? text.completeEvent : text.groupPhotos) {
                    overview.sheet = .event(event)
                },
                others: [.init(title: text.dismiss) {
                    event.isConfirmed ? overview.leaveWithoutPlace(event) : overview.refuse(event)
                }]
            )
        }
        if events.count > Self.most { Text(text.more(events.count - Self.most)).foregroundStyle(.secondary) }
    }
}

/// The photos of one event, to take out the wrong ones and to choose what they share.
struct EventSheet: View {
    let event: PhotoEvent
    let overview: FolderOverviewModel
    let text: AppText
    @Environment(\.dismiss) private var dismiss
    @State private var leftOut: Set<String> = []
    @State private var wantsAlbum: Bool
    @State private var wantsDate = true
    @State private var typedName: String?
    /// `nil` before a click. Then the number of a place, or -1 for none of them.
    @State private var clickedPlace: Int?
    @State private var shared: SharedDetails?
    /// The photos that `shared` talks about.
    @State private var sharedPaths: [String] = []

    /// More places than this do not help to choose.
    private static let mostPlaces = 5
    private static let noPlace = -1

    init(event: PhotoEvent, overview: FolderOverviewModel, text: AppText) {
        self.event = event
        self.overview = overview
        self.text = text
        _wantsAlbum = State(initialValue: !event.isConfirmed)
    }

    private var chosen: [String] { event.filePaths.filter { !leftOut.contains($0) } }

    /// In a confirmed event, the person may have left some photos without a place on purpose.
    private var missingPlace: [String] {
        let missing = shared?.place?.missing ?? []
        guard event.isConfirmed else { return missing }
        return missing.filter { event.place?.missing.contains($0) == true }
    }

    private var places: [EventPlace.Choice] {
        missingPlace.isEmpty ? [] : Array((shared?.place?.choices ?? []).prefix(Self.mostPlaces))
    }

    private var place: Int { clickedPlace ?? (shared?.place?.isSure == true && !places.isEmpty ? 0 : Self.noPlace) }
    private var date: SharedDetails.SharedDate? {
        event.isConfirmed || shared?.date?.missing.isEmpty != false ? nil : shared?.date
    }
    private var name: String { typedName ?? shared?.name ?? "" }

    /// The field also writes what it already shows, as soon as it is on the screen. Nobody typed that.
    private var albumName: Binding<String> {
        Binding { name } set: { if $0 != name { typedName = $0 } }
    }

    private var edits: [PhotoEdit] {
        var edits: [PhotoEdit] = []
        if wantsDate, let date {
            edits.append(PhotoEdit(patch: MediaMetadataPatch(exifDateString: date.exifDateString), paths: date.missing))
        }
        if places.indices.contains(place) { edits.append(PhotoEdit(patch: places[place].patch, paths: missingPlace)) }
        return edits
    }

    private var canConfirm: Bool {
        guard !overview.isBusy, sharedPaths == chosen, chosen.count > 1 else { return false }
        return wantsAlbum ? !name.trimmingCharacters(in: .whitespaces).isEmpty : !edits.isEmpty
    }

    var body: some View {
        let clues = text.clues(event.clues)
        CheckSheet(
            title: event.isConfirmed ? text.completeEventTitle : text.sameEventQuestion,
            note: (clues.isEmpty ? "" : "\(clues). ") + (event.isConfirmed ? text.completeEventHint : text.sameEventHint)
        ) {
            Section { PhotoPicker(paths: event.filePaths, leftOut: $leftOut, overview: overview) }
            Section {
                if !event.isConfirmed {
                    Toggle(text.createAnAlbum, isOn: $wantsAlbum)
                    if wantsAlbum { TextField(text.albumName, text: albumName) }
                }
                if let date { Toggle(text.giveDate(date.displayLabel, date.missing.count), isOn: $wantsDate) }
                if !places.isEmpty {
                    Picker(selection: Binding { place } set: { clickedPlace = $0 }) {
                        ForEach(Array(places.enumerated()), id: \.offset) { number, choice in
                            Text("\(choice.suggestion.label) · \(text.photoCount(choice.photoCount))").tag(number)
                        }
                        Text(text.noPlaceToAdd).tag(Self.noPlace)
                    } label: {
                        Text(text.placeToGive(missingPlace.count))
                        if shared?.place?.isSure == false { Text(text.placesDiffer) }
                    }
                    .pickerStyle(.radioGroup)
                }
            }
            .disabled(overview.isBusy)
        } buttons: {
            Button(text.notSameEvent) { overview.refuse(event) }.disabled(overview.isBusy)
            Spacer()
            Button(text.cancel, role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
            Button(event.isConfirmed ? text.giveThisPlace : text.groupPhotos(chosen.count), action: confirm)
                .keyboardShortcut(.defaultAction)
                .disabled(!canConfirm)
        }
        // Each photo that is taken out can change what the others share.
        .task(id: leftOut) {
            let paths = chosen
            let found = await overview.sharedDetails(of: paths)
            guard !Task.isCancelled else { return }
            // The number of a place is about the places before. "No place" stays an answer.
            if clickedPlace != Self.noPlace { clickedPlace = nil }
            (shared, sharedPaths) = (found, paths)
        }
    }

    private func confirm() {
        let given = places.indices.contains(place) ? missingPlace : []
        let waiting = event.isConfirmed ? event.place?.missing ?? [] : missingPlace
        overview.confirm(event, .init(
            paths: chosen,
            album: wantsAlbum ? name.trimmingCharacters(in: .whitespaces) : nil,
            edits: edits,
            withoutPlace: waiting.filter { !given.contains($0) }
        ))
    }
}
