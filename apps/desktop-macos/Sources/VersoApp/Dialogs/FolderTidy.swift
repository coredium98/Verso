import Foundation
import VersoSystem

/// What Verso can tidy in the names of a folder or of one of its subfolders, as the shared core found it.
struct FolderTidy: Equatable, Sendable {
    /// In the order they are done: the numbers use the names that the others leave.
    enum Task: String, CaseIterable, Sendable {
        case trimSpaces
        case capitalizeFolders
        case numberExisting
    }

    struct Place: Encodable, Equatable, Sendable {
        let ruleID: String
        var relativeSubfolderPath: String?
    }

    struct Spaces: Decodable, Equatable, Sendable {
        enum Kind: String, Codable, Sendable {
            case leading
            case trailing
            case doubleSpaces
        }

        struct Sample: Decodable, Equatable, Sendable {
            let originalFilename: String
            let cleanedFilename: String
        }

        struct Category: Decodable, Equatable, Identifiable, Sendable {
            let kind: Kind
            let fileCount: Int
            let sample: Sample
            var id: Kind { kind }
        }

        let totalFiles: Int
        let categories: [Category]
    }

    struct Capitals: Decodable, Equatable, Sendable {
        struct Sample: Decodable, Equatable, Sendable {
            let original: String
            let capitalized: String
        }

        let totalFolders: Int
        let totalFiles: Int
        let folderSamples: [Sample]
        let fileSamples: [Sample]
    }

    struct Numbers: Decodable, Equatable, Sendable {
        let totalFiles: Int
        let affectedDirectories: Int
        let samples: [Renamed]
    }

    struct Renamed: Decodable, Equatable, Sendable {
        let originalFilename: String
        let newFilename: String
    }

    /// What the person keeps of it.
    struct Choice: Equatable, Sendable {
        var spaces: Set<Spaces.Kind>
        var capitalizes: Bool
        var renamesFiles = true
        var numbers: Bool

        var isEmpty: Bool { spaces.isEmpty && !capitalizes && !numbers }
    }

    let place: Place
    /// The folder was just added: Verso proposes, nobody asked.
    let isOffered: Bool
    var spaces: Spaces?
    var capitals: Capitals?
    var numbers: Numbers?

    var isEmpty: Bool { spaces == nil && capitals == nil && numbers == nil }

    var everything: Choice {
        Choice(
            spaces: Set(spaces?.categories.map(\.kind) ?? []), capitalizes: capitals != nil, numbers: numbers != nil
        )
    }

    /// Only keeps the tasks that would change something.
    @MainActor
    static func find(_ tasks: [Task], in place: Place, isOffered: Bool, folders: WatchedFolders) async throws -> FolderTidy {
        var found = FolderTidy(place: place, isOffered: isOffered)
        let rule = Place(ruleID: place.ruleID)
        async let spaces: Spaces? = tasks.contains(.trimSpaces) ? folders.ask("previewWhitespaceCleanup", place) : nil
        async let capitals: Capitals? = tasks.contains(.capitalizeFolders) ? folders.ask("previewCapitalizeFolders", rule) : nil
        async let numbers: Numbers? = tasks.contains(.numberExisting) ? folders.ask("previewNumberExisting", place) : nil
        if let spaces = try await spaces, spaces.totalFiles > 0 { found.spaces = spaces }
        if let capitals = try await capitals, capitals.totalFolders + capitals.totalFiles > 0 { found.capitals = capitals }
        if let numbers = try await numbers, numbers.totalFiles > 0 { found.numbers = numbers }
        return found
    }

    /// Does what the person kept. Returns how many names changed.
    @MainActor
    func run(_ choice: Choice, daemon: DaemonController) async throws -> Int {
        struct Cleanup: Encodable, Sendable {
            let ruleID: String
            let relativeSubfolderPath: String?
            let kinds: [Spaces.Kind]
        }
        struct Capitalization: Encodable, Sendable {
            let ruleID: String
            let syncFilenames: Bool
        }
        var before = WatchedLibrary.read(try await daemon.folders.snapshot())
        var changed = 0
        func run(_ command: String, _ payload: some Encodable & Sendable) async throws {
            let after = WatchedLibrary.read(try await daemon.change(command, payload))
            changed += after?.renamedCount(since: before) ?? 0
            before = after
        }
        if spaces != nil, !choice.spaces.isEmpty {
            let kinds = choice.spaces.sorted { $0.rawValue < $1.rawValue }
            try await run("executeWhitespaceCleanup", Cleanup(
                ruleID: place.ruleID, relativeSubfolderPath: place.relativeSubfolderPath, kinds: kinds
            ))
        }
        if capitals != nil, choice.capitalizes {
            try await run("executeCapitalizeFolders", Capitalization(
                ruleID: place.ruleID, syncFilenames: choice.renamesFiles
            ))
        }
        if numbers != nil, choice.numbers { try await run("executeNumberExisting", place) }
        return changed
    }
}
