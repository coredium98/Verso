import Foundation
import Observation
import VersoMetadata
import VersoSystem

/// A place that the person can choose, and where it comes from.
struct PlaceSuggestion: Codable, Equatable, Identifiable, Sendable {
    enum Source: String, Codable, Sendable {
        case local
        case openstreetmap
        /// The place of another photo.
        case photo
    }

    let id: String
    let label: String
    let city: String
    let state: String
    let country: String
    var sublocation: String?
    /// Missing when only the name is known.
    let latitude: Double?
    let longitude: Double?
    let source: Source

    var gps: GPSCoordinate? {
        guard let latitude, let longitude else { return nil }
        return GPSCoordinate(latitude: latitude, longitude: longitude)
    }

    /// "Louvre, Paris" or "Paris".
    var shortLabel: String {
        let names = [sublocation ?? "", city].filter { !$0.isEmpty }
        return names.isEmpty ? label : names.joined(separator: ", ")
    }
}

/// A place of the list, or what the person typed.
struct DraftPlace: Codable, Equatable, Sendable {
    var query = ""
    var chosen: PlaceSuggestion?

    init(query: String) { self.query = query }

    init(_ chosen: PlaceSuggestion) {
        query = chosen.label
        self.chosen = chosen
    }

    var label: String { chosen?.shortLabel ?? query.trimmingCharacters(in: .whitespaces) }
}

/// What the person typed. A field that is `nil` was not touched. An empty one erases the people or the
/// caption. A date and a place can only be replaced.
struct DraftFields: Codable, Equatable, Sendable {
    var date: String?
    var place: DraftPlace?
    var people: String?
    var caption: String?

    var isEmpty: Bool { self == DraftFields() }

    static func names(in text: String) -> [String] {
        text.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    }

    var patch: MediaMetadataPatch? { patch(addingPeople: false) }

    /// What to write in the photos: only the fields that the person filled. `addingPeople` keeps the
    /// people already named, for photos that do not have the same ones.
    func patch(addingPeople: Bool) -> MediaMetadataPatch? {
        var patch = MediaMetadataPatch()
        func filled(_ text: String?) -> String? {
            let text = text?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            return text.isEmpty ? nil : text
        }
        patch.dateText = filled(date)
        if let chosen = place?.chosen {
            // An empty name removes the one of the previous place.
            (patch.city, patch.state, patch.country) = (chosen.city, chosen.state, chosen.country)
            (patch.gps, patch.sublocation) = (chosen.gps, filled(chosen.sublocation) ?? "")
        } else {
            // The text replaces the whole place. The core finds the towns that it knows.
            patch.placeText = filled(place?.query)
            if patch.placeText != nil { (patch.city, patch.state, patch.country) = ("", "", "") }
        }
        // Like the caption: an empty field that the person touched removes what the photo has.
        if addingPeople { patch.addedPeople = people.map(Self.names) } else { patch.people = people.map(Self.names) }
        patch.caption = caption == "" ? "" : filled(caption)
        return patch == MediaMetadataPatch() ? nil : patch
    }
}

/// The texts that are not saved yet. The shared core keeps them, also after the app closes, and moves
/// them with the photos that are renamed. The screen answers at once from this copy.
@MainActor
@Observable
final class PhotoDrafts {
    struct Draft: Codable, Equatable, Sendable {
        let filePaths: [String]
        var fields: DraftFields
    }

    private(set) var all: [Draft] = []

    @ObservationIgnored let changes = Observers<Void>()
    @ObservationIgnored private let folders: WatchedFolders
    /// The latest text of each group of photos that the core does not have yet.
    @ObservationIgnored private var unsent: [Draft] = []
    @ObservationIgnored private var sending: Task<Void, Never>?
    @ObservationIgnored private var readings = 0
    /// How many times the person changed a text.
    @ObservationIgnored private var edits = 0

    init(folders: WatchedFolders) {
        self.folders = folders
    }

    var unsavedPaths: Set<String> { Set(all.flatMap(\.filePaths)) }

    func fields(for paths: [String]) -> DraftFields {
        all.first { Self.isSame($0.filePaths, paths) }?.fields ?? DraftFields()
    }

    /// A text that waits for a group with one of these photos.
    func group(with paths: [String]) -> Draft? {
        all.last { draft in draft.filePaths.count > 1 && paths.contains(where: draft.filePaths.contains) }
    }

    func set(_ fields: DraftFields, for paths: [String]) {
        guard !paths.isEmpty, fields != self.fields(for: paths) else { return }
        let draft = Draft(filePaths: paths, fields: fields)
        all.removeAll { Self.isSame($0.filePaths, paths) }
        if !fields.isEmpty { all.append(draft) }
        unsent.removeAll { Self.isSame($0.filePaths, paths) }
        unsent.append(draft)
        edits += 1
        send()
        changes.send(())
    }

    /// Forgets what was saved, unless the person typed something else in the meantime. `left` stays typed.
    func forget(_ paths: [String], saved: DraftFields, but left: DraftFields = DraftFields()) {
        if fields(for: paths) == saved { set(left, for: paths) }
    }

    /// The text follows the photos it was typed for, unless the other ones already have a text.
    func carry(from paths: [String], to others: [String]) {
        let typed = fields(for: paths)
        guard !typed.isEmpty, !Self.isSame(paths, others), others.contains(where: paths.contains),
              fields(for: others).isEmpty else { return }
        set(DraftFields(), for: paths)
        set(typed, for: others)
    }

    /// Reads the texts again, with the photos where they are now.
    func reload() async {
        readings += 1
        let reading = readings
        while true {
            await sending?.value
            let known = edits
            let kept: [Draft]? = try? await folders.ask("getDrafts", [String: String]())
            // The person typed in the meantime: this answer is already old.
            if sending != nil || known != edits { continue }
            // A later reading knows the latest names, even when its answer comes first.
            guard reading == readings, let kept, kept != all else { return }
            all = kept
            return changes.send(())
        }
    }

    /// One text at a time: while the core writes one, only the latest of the others waits.
    private func send() {
        guard sending == nil else { return }
        sending = Task {
            while !unsent.isEmpty {
                let draft = unsent.removeFirst()
                // Nothing is lost on the screen, and the next letter tries again.
                let _: Bool?? = try? await folders.ask("saveDraft", draft)
            }
            sending = nil
        }
    }

    private static func isSame(_ paths: [String], _ others: [String]) -> Bool {
        paths.count == others.count && Set(paths) == Set(others)
    }
}
