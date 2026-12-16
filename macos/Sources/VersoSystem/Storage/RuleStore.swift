import Foundation
import VersoCore

/// Portable JSON state persisted on disk (compatible across Swift and future Rust/Tauri engines).
public struct PersistedAppState: Codable, Sendable, Equatable {
    public var schemaVersion: Int
    public var isGloballyPaused: Bool
    public var uiLanguage: String
    public var rules: [FolderRule]
    public var recentActivity: [RenameRecord]

    public init(
        schemaVersion: Int = 1,
        isGloballyPaused: Bool = false,
        uiLanguage: String = "fr",
        rules: [FolderRule] = [],
        recentActivity: [RenameRecord] = []
    ) {
        self.schemaVersion = schemaVersion
        self.isGloballyPaused = isGloballyPaused
        self.uiLanguage = uiLanguage
        self.rules = rules
        self.recentActivity = recentActivity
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

    public func load() -> PersistedAppState {
        guard FileManager.default.fileExists(atPath: fileURL.path),
              let data = try? Data(contentsOf: fileURL) else {
            let preferredLang = Locale.preferredLanguages.first?.lowercased().hasPrefix("fr") == true ? "fr" : "en"
            return PersistedAppState(uiLanguage: preferredLang)
        }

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
        if let decoded = try? decoder.decode(PersistedAppState.self, from: data) {
            return decoded
        }

        return PersistedAppState()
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
