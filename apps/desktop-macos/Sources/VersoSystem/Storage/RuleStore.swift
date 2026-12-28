import Foundation
import VersoCore

/// Portable JSON state persisted on disk (compatible across Swift and future Rust/Tauri engines).
public struct PersistedAppState: Codable, Sendable, Equatable {
    public var schemaVersion: Int
    public var isGloballyPaused: Bool
    public var masterFilesLocked: Bool
    public var showMenuBarExtra: Bool
    public var uiLanguage: String
    public var rules: [FolderRule]
    public var recentActivity: [RenameRecord]

    public init(
        schemaVersion: Int = 1,
        isGloballyPaused: Bool = false,
        masterFilesLocked: Bool = false,
        showMenuBarExtra: Bool = true,
        uiLanguage: String = "fr",
        rules: [FolderRule] = [],
        recentActivity: [RenameRecord] = []
    ) {
        self.schemaVersion = schemaVersion
        self.isGloballyPaused = isGloballyPaused
        self.masterFilesLocked = masterFilesLocked
        self.showMenuBarExtra = showMenuBarExtra
        self.uiLanguage = uiLanguage
        self.rules = rules
        self.recentActivity = recentActivity
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.schemaVersion = try container.decodeIfPresent(Int.self, forKey: .schemaVersion) ?? 1
        self.isGloballyPaused = try container.decodeIfPresent(Bool.self, forKey: .isGloballyPaused) ?? false
        self.masterFilesLocked = try container.decodeIfPresent(Bool.self, forKey: .masterFilesLocked) ?? false
        self.showMenuBarExtra = try container.decodeIfPresent(Bool.self, forKey: .showMenuBarExtra) ?? true
        self.uiLanguage = try container.decodeIfPresent(String.self, forKey: .uiLanguage) ?? "fr"
        self.rules = try container.decodeIfPresent([FolderRule].self, forKey: .rules) ?? []
        self.recentActivity = try container.decodeIfPresent([RenameRecord].self, forKey: .recentActivity) ?? []
    }
}

public final class RuleStore: Sendable {
    public let fileURL: URL

    public init(fileURL: URL? = nil) {
        if let fileURL {
            self.fileURL = fileURL
        } else {
            let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
                ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support")
            self.fileURL = appSupport
                .appendingPathComponent("Verso", isDirectory: true)
                .appendingPathComponent("state.json", isDirectory: false)
        }
    }

    /// Loads the state. A file that cannot be read is set aside, never overwritten, and the copy
    /// made at the last successful start is used instead.
    public func load() -> PersistedAppState {
        if let state = read(fileURL) {
            let backup = sibling("backup")
            if let data = try? Data(contentsOf: fileURL) {
                try? data.write(to: backup, options: .atomic)
            }
            return state
        }
        if FileManager.default.fileExists(atPath: fileURL.path) {
            let seconds = Int(Date().timeIntervalSince1970)
            try? FileManager.default.moveItem(at: fileURL, to: sibling("damaged-\(seconds)"))
        }
        if let state = read(sibling("backup")) {
            return state
        }
        let prefersFrench = Locale.preferredLanguages.first?.lowercased().hasPrefix("fr") == true
        return PersistedAppState(uiLanguage: prefersFrench ? "fr" : "en")
    }

    private func sibling(_ label: String) -> URL {
        let stem = fileURL.deletingPathExtension().lastPathComponent
        return fileURL.deletingLastPathComponent().appendingPathComponent("\(stem).\(label).json")
    }

    private func read(_ url: URL) -> PersistedAppState? {
        guard let data = try? Data(contentsOf: url) else { return nil }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let container = try decoder.singleValueContainer()
            let text = try container.decode(String.self)
            if let date = Self.makeFormatter(fractional: true).date(from: text)
                ?? Self.makeFormatter(fractional: false).date(from: text) {
                return date
            }
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Invalid ISO8601 date: \(text)")
        }
        return try? decoder.decode(PersistedAppState.self, from: data)
    }

    public func save(_ state: PersistedAppState) throws {
        let directory = fileURL.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)

        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        encoder.dateEncodingStrategy = .custom { date, encoder in
            var container = encoder.singleValueContainer()
            try container.encode(Self.makeFormatter(fractional: true).string(from: date))
        }

        let data = try encoder.encode(state)
        try data.write(to: fileURL, options: .atomic)
    }

    private static func makeFormatter(fractional: Bool) -> ISO8601DateFormatter {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = fractional
            ? [.withInternetDateTime, .withFractionalSeconds]
            : [.withInternetDateTime]
        return formatter
    }
}
