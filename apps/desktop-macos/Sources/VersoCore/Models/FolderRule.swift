import Foundation

/// Defines how a watched root folder applies naming rules to its hierarchy.
public enum RuleTargetMode: String, Codable, Sendable, CaseIterable {
    /// Applies rules inside subfolders of the watched folder (each subfolder uses its own name by default, or an override).
    case subfolders
    /// Applies the rule directly to files dropped at the root of the watched folder.
    case directFolder
}

/// Defines whether sequence counters track numbers independently per prefix or continuously across the entire folder.
public enum CounterScope: String, Codable, Sendable, CaseIterable {
    /// Each batch prefix maintains its own sequence (`XYZ-1..3`, then switching to `CDE` starts at `CDE-1`, and returning to `XYZ` continues at `XYZ-4`).
    case perPrefix
    /// Sequence numbers increment continuously across all prefixes used in the folder (`XYZ-1..3`, then switching to `CDE` continues at `CDE-4`).
    case perFolder
}

/// Defines which media categories trigger automatic renaming.
public enum MediaFilterMode: String, Codable, Sendable, CaseIterable {
    case photosAndVideos
    case photosOnly
    case videosOnly
    case allFiles

    public func matches(_ kind: MediaKind) -> Bool {
        switch self {
        case .photosAndVideos:
            return kind == .photo || kind == .video
        case .photosOnly:
            return kind == .photo
        case .videosOnly:
            return kind == .video
        case .allFiles:
            return true
        }
    }
}

/// Optional per-subfolder override within a parent folder rule.
public struct SubfolderOverride: Codable, Sendable, Equatable, Identifiable {
    /// Relative path from the watched root folder (using `/` separators).
    public var relativePath: String
    /// Custom active batch prefix. When empty or nil, falls back to the subfolder's directory name.
    public var customPrefix: String
    /// Whether automatic renaming is paused specifically for this subfolder.
    public var isPaused: Bool
    /// Optional counter scope override for this subfolder.
    public var counterScopeOverride: CounterScope?
    /// Historical prefixes used in this subfolder so prior batches are never re-renamed when switching batches.
    public var knownPrefixes: Set<String>
    /// Baseline filenames present before the current prefix was set, protected from retroactive renaming.
    public var baselineFilenames: Set<String>

    public var id: String { relativePath }

    public init(
        relativePath: String,
        customPrefix: String = "",
        isPaused: Bool = false,
        counterScopeOverride: CounterScope? = nil,
        knownPrefixes: Set<String> = [],
        baselineFilenames: Set<String> = []
    ) {
        self.relativePath = relativePath
        self.customPrefix = customPrefix
        self.isPaused = isPaused
        self.counterScopeOverride = counterScopeOverride
        self.knownPrefixes = knownPrefixes
        self.baselineFilenames = baselineFilenames
    }
}

/// Configuration for a watched folder managed by Verso.
public struct FolderRule: Codable, Sendable, Equatable, Identifiable {
    public var id: UUID
    public var folderPath: String
    public var isEnabled: Bool
    public var targetMode: RuleTargetMode
    /// Custom prefix for `.directFolder` mode. When empty, defaults to the folder's name.
    public var customPrefix: String
    public var separator: String
    /// Minimum digits for sequence formatting (`1` -> `1, 2`, `2` -> `01, 02`, `3` -> `001, 002`).
    public var zeroPadDigits: Int
    public var counterScope: CounterScope
    public var mediaFilter: MediaFilterMode
    public var lowercaseExtension: Bool
    /// Whether `.subfolders` mode watches nested subfolders deeper than 1 level.
    public var includeNestedSubfolders: Bool
    /// Automatically capitalize first letter and trim stray spaces on newly added subfolders.
    public var autoNormalizeSubfolders: Bool
    /// Security-scoped bookmark data when selected via Finder Open Panel.
    public var bookmarkData: Data?
    /// Historical prefixes used directly in `folderPath`.
    public var knownPrefixes: Set<String>
    /// Baseline filenames in `folderPath` protected from retroactive renaming.
    public var baselineFilenames: Set<String>
    /// Keyed by relative subfolder path.
    public var subfolderOverrides: [String: SubfolderOverride]
    /// Confirmed auto-routing rules mapping normalized root filename keyword -> relative subfolder path.
    public var savedInboxRoutes: [String: String]
    /// User-confirmed noisy download prefixes stripped automatically before keyword extraction.
    public var ignoredRootPrefixes: [String]
    public var createdAt: Date

    public init(
        id: UUID = UUID(),
        folderPath: String,
        isEnabled: Bool = true,
        targetMode: RuleTargetMode = .subfolders,
        customPrefix: String = "",
        separator: String = "-",
        zeroPadDigits: Int = 1,
        counterScope: CounterScope = .perPrefix,
        mediaFilter: MediaFilterMode = .photosAndVideos,
        lowercaseExtension: Bool = false,
        includeNestedSubfolders: Bool = true,
        autoNormalizeSubfolders: Bool = true,
        bookmarkData: Data? = nil,
        knownPrefixes: Set<String> = [],
        baselineFilenames: Set<String> = [],
        subfolderOverrides: [String: SubfolderOverride] = [:],
        savedInboxRoutes: [String: String] = [:],
        ignoredRootPrefixes: [String] = [],
        createdAt: Date = Date()
    ) {
        self.id = id
        self.folderPath = URL(fileURLWithPath: folderPath).standardizedFileURL.path
        self.isEnabled = isEnabled
        self.targetMode = targetMode
        self.customPrefix = FilenameSanitizer.sanitizePrefix(customPrefix)
        self.separator = FilenameSanitizer.sanitizeSeparator(separator)
        self.zeroPadDigits = max(1, min(6, zeroPadDigits))
        self.counterScope = counterScope
        self.mediaFilter = mediaFilter
        self.lowercaseExtension = lowercaseExtension
        self.includeNestedSubfolders = includeNestedSubfolders
        self.autoNormalizeSubfolders = autoNormalizeSubfolders
        self.bookmarkData = bookmarkData
        self.knownPrefixes = knownPrefixes
        self.baselineFilenames = baselineFilenames
        self.subfolderOverrides = subfolderOverrides
        self.savedInboxRoutes = savedInboxRoutes
        self.ignoredRootPrefixes = ignoredRootPrefixes
        self.createdAt = createdAt
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(UUID.self, forKey: .id)
        folderPath = try c.decode(String.self, forKey: .folderPath)
        isEnabled = try c.decode(Bool.self, forKey: .isEnabled)
        targetMode = try c.decode(RuleTargetMode.self, forKey: .targetMode)
        customPrefix = try c.decode(String.self, forKey: .customPrefix)
        separator = try c.decode(String.self, forKey: .separator)
        zeroPadDigits = try c.decode(Int.self, forKey: .zeroPadDigits)
        counterScope = try c.decode(CounterScope.self, forKey: .counterScope)
        mediaFilter = try c.decode(MediaFilterMode.self, forKey: .mediaFilter)
        lowercaseExtension = try c.decode(Bool.self, forKey: .lowercaseExtension)
        includeNestedSubfolders = try c.decode(Bool.self, forKey: .includeNestedSubfolders)
        autoNormalizeSubfolders = try c.decodeIfPresent(Bool.self, forKey: .autoNormalizeSubfolders) ?? true
        bookmarkData = try c.decodeIfPresent(Data.self, forKey: .bookmarkData)
        knownPrefixes = try c.decode(Set<String>.self, forKey: .knownPrefixes)
        baselineFilenames = try c.decode(Set<String>.self, forKey: .baselineFilenames)
        subfolderOverrides = try c.decode([String: SubfolderOverride].self, forKey: .subfolderOverrides)
        savedInboxRoutes = try c.decodeIfPresent([String: String].self, forKey: .savedInboxRoutes) ?? [:]
        ignoredRootPrefixes = try c.decodeIfPresent([String].self, forKey: .ignoredRootPrefixes) ?? []
        createdAt = try c.decode(Date.self, forKey: .createdAt)
    }

    public var folderName: String {
        URL(fileURLWithPath: folderPath).lastPathComponent
    }

    public var effectiveDirectPrefix: String {
        let cleaned = FilenameSanitizer.sanitizePrefix(customPrefix)
        return cleaned.isEmpty ? FilenameSanitizer.sanitizePrefix(folderName) : cleaned
    }
}
