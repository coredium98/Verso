import Foundation
import Observation
import VersoSystem

/// What the shared core understands of a date that the person types.
@MainActor
@Observable
final class DateReader {
    enum Answer: Equatable {
        case nothing
        /// The core did not answer yet.
        case reading
        case date(TypedDate)
        case unreadable
        /// `5 7 94` has several readings: only the person knows.
        case unclear([TypedDate])

        /// Saving the other fields would lose a date that Verso cannot read.
        var canSave: Bool {
            switch self {
            case .nothing, .date: true
            case .reading, .unreadable, .unclear: false
            }
        }

        var date: TypedDate? { if case let .date(date) = self { date } else { nil } }
    }

    private(set) var answer = Answer.nothing

    @ObservationIgnored private let folders: WatchedFolders
    @ObservationIgnored private var text = ""
    @ObservationIgnored private var reading: Task<Void, Never>?

    init(folders: WatchedFolders) {
        self.folders = folders
    }

    func read(_ text: String) {
        guard text != self.text else { return }
        self.text = text
        reading?.cancel()
        guard !text.trimmingCharacters(in: .whitespaces).isEmpty else { return answer = .nothing }
        answer = .reading
        reading = Task {
            let date = await understand(text)
            guard !Task.isCancelled else { return }
            if let date { return answer = .date(date) }
            let readings: [TypedDate] = (try? await folders.ask("readUnclearDate", ["text": text])) ?? []
            guard !Task.isCancelled else { return }
            answer = readings.isEmpty ? .unreadable : .unclear(readings)
        }
    }

    /// Nothing for a date that Verso cannot read.
    func understand(_ text: String) async -> TypedDate? {
        if case let .date(date) = answer, text == self.text { return date }
        let dates: [TypedDate?]? = try? await folders.ask("readDates", ["texts": [text]])
        return dates?.first.flatMap { $0 }
    }
}

/// The places for what the person types: the towns that Verso knows. The ones of OpenStreetMap come only
/// when the person asks for them, since the text then leaves the Mac.
@MainActor
@Observable
final class PlaceSearch {
    enum Online {
        /// The text is too short to look online.
        case unavailable
        case available, searching, done, failed
    }

    private static let most = 8
    /// The core looks online from this length.
    private static let shortestOnline = 3

    private(set) var found: [PlaceSuggestion] = []
    private(set) var online = Online.unavailable

    @ObservationIgnored private let folders: WatchedFolders
    @ObservationIgnored private var text = ""
    @ObservationIgnored private var search: Task<Void, Never>?

    init(folders: WatchedFolders) {
        self.folders = folders
    }

    /// Nothing leaves the Mac.
    func look(for query: String) {
        search?.cancel()
        text = query.trimmingCharacters(in: .whitespaces)
        online = text.count >= Self.shortestOnline ? .available : .unavailable
        guard !text.isEmpty else { return found = [] }
        search = Task { [text] in
            let towns: [PlaceSuggestion] = (try? await folders.ask("findKnownPlaces", ["text": text])) ?? []
            if !Task.isCancelled { found = Array(towns.prefix(Self.most)) }
        }
    }

    /// Sends the text to OpenStreetMap.
    func lookOnline(language: String) {
        guard online == .available || online == .failed else { return }
        search?.cancel()
        online = .searching
        search = Task { [text] in
            let request = ["query": text, "language": language]
            let all: [PlaceSuggestion]? = try? await folders.ask("searchPlaces", request)
            guard !Task.isCancelled else { return }
            online = all == nil ? .failed : .done
            if let all { found = Array(all.prefix(Self.most)) }
        }
    }
}

/// The names for what the person types: the ones of Contacts first, then the people of the folder.
@MainActor
@Observable
final class NameSearch {
    struct Name: Equatable, Identifiable {
        let name: String
        let isContact: Bool
        var id: String { name.lowercased() }
    }

    private static let most = 6
    private static let shortest = 2

    private(set) var found: [Name] = []
    /// Nobody in Contacts has this exact name.
    private(set) var newContact: String?

    @ObservationIgnored private let exports: ExportController
    @ObservationIgnored private let people: () -> [String]
    @ObservationIgnored private var search: Task<Void, Never>?

    /// `people` gives the names of the open folder.
    init(exports: ExportController, people: @escaping () -> [String]) {
        self.exports = exports
        self.people = people
    }

    func look(for query: String) {
        search?.cancel()
        newContact = nil
        let text = query.trimmingCharacters(in: .whitespaces)
        guard text.count >= Self.shortest else { return found = [] }
        let known = people().filter { $0.localizedCaseInsensitiveContains(text) }
        // The contacts that were found for the last letters stay until the next ones.
        let previous = found.filter { $0.isContact && $0.name.localizedCaseInsensitiveContains(text) }
        show(previous.map(\.name), known, for: text)
        search = Task {
            try? await Task.sleep(for: .milliseconds(150))
            guard !Task.isCancelled else { return }
            let contacts = await exports.searchContacts(text)
            guard !Task.isCancelled else { return }
            show(contacts, known, for: text)
            newContact = contacts.contains { $0.caseInsensitiveCompare(text) == .orderedSame } ? nil : text
        }
    }

    /// The name that is typed in full comes first. It stays: the person sees that Verso knows it.
    private func show(_ contacts: [String], _ known: [String], for typed: String) {
        var seen: Set<String> = []
        let names = contacts.map { Name(name: $0, isContact: true) } + known.map { Name(name: $0, isContact: false) }
        let each = names.filter { seen.insert($0.id).inserted }
        let isTyped = { (name: Name) in name.id == typed.lowercased() }
        found = Array((each.filter(isTyped) + each.filter { !isTyped($0) }).prefix(Self.most))
    }
}
