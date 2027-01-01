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

        /// Saving the other fields would lose a date that Verso cannot read.
        var canSave: Bool {
            switch self {
            case .nothing, .date: true
            case .reading, .unreadable: false
            }
        }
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
            let dates: [TypedDate?]? = try? await folders.ask("readDates", ["texts": [text]])
            guard !Task.isCancelled else { return }
            answer = dates?.first.flatMap { $0 }.map(Answer.date) ?? .unreadable
        }
    }
}

/// The places for what the person types: at once the towns that Verso knows, then also the ones of
/// OpenStreetMap.
@MainActor
@Observable
final class PlaceSearch {
    private static let most = 8
    /// The core looks online from this length.
    private static let shortestOnline = 3

    private(set) var found: [PlaceSuggestion] = []
    private(set) var isSearching = false

    @ObservationIgnored private let folders: WatchedFolders
    @ObservationIgnored private var search: Task<Void, Never>?

    init(folders: WatchedFolders) {
        self.folders = folders
    }

    func look(for query: String, language: String) {
        search?.cancel()
        isSearching = false
        let text = query.trimmingCharacters(in: .whitespaces)
        guard !text.isEmpty else { return found = [] }
        let isOnline = text.count >= Self.shortestOnline
        search = Task {
            let towns: [PlaceSuggestion] = (try? await folders.ask("findKnownPlaces", ["text": text])) ?? []
            guard !Task.isCancelled else { return }
            // The last places stay until the next ones, instead of an empty list after each letter.
            if !towns.isEmpty || !isOnline { found = Array(towns.prefix(Self.most)) }
            guard isOnline else { return }
            isSearching = true
            try? await Task.sleep(for: .milliseconds(350))
            guard !Task.isCancelled else { return }
            let request = ["query": text, "language": language]
            let all: [PlaceSuggestion]? = try? await folders.ask("searchPlaces", request)
            guard !Task.isCancelled else { return }
            isSearching = false
            found = Array((all ?? towns).prefix(Self.most))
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
        show(previous.map(\.name), known, without: text)
        search = Task {
            try? await Task.sleep(for: .milliseconds(150))
            guard !Task.isCancelled else { return }
            let contacts = await exports.searchContacts(text)
            guard !Task.isCancelled else { return }
            show(contacts, known, without: text)
            newContact = contacts.contains { $0.caseInsensitiveCompare(text) == .orderedSame } ? nil : text
        }
    }

    private func show(_ contacts: [String], _ known: [String], without typed: String) {
        var seen: Set<String> = [typed.lowercased()]
        let names = contacts.map { Name(name: $0, isContact: true) } + known.map { Name(name: $0, isContact: false) }
        found = Array(names.filter { seen.insert($0.id).inserted }.prefix(Self.most))
    }
}
