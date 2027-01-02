import Foundation
import VersoSystem

/// How each folder names its photos, as the shared core describes it.
struct NamingRules: Decodable, Equatable, Sendable {
    enum Counter: String, Codable, Sendable {
        case perPrefix
        case perFolder
    }

    enum Files: String, Codable, CaseIterable, Sendable {
        case photosAndVideos
        case photosOnly
        case videosOnly
        case allFiles
    }

    struct Settings: Codable, Equatable, Sendable {
        var isEnabled: Bool
        var targetMode: WatchedFolders.TargetMode
        var counterScope: Counter
        var separator: String
        var zeroPadDigits: Int
        var mediaFilter: Files
        var includeNestedSubfolders: Bool
        var autoNormalizeSubfolders: Bool
        var lowercaseExtension: Bool
    }

    /// What a subfolder does in its own way.
    struct OwnSettings: Codable, Equatable, Sendable {
        /// Empty: Verso uses the name it finds in the folder.
        var customPrefix = ""
        var isPaused = false
        /// `nil`: like the whole folder.
        var counterScopeOverride: Counter?

        var isDefault: Bool { self == OwnSettings() }
    }

    struct Series: Decodable, Equatable, Hashable, Sendable {
        let prefix: String
        /// What is between the name and the number.
        let separator: String
        let fileCount: Int
        let minNumber: Int
        let maxNumber: Int
    }

    struct Subfolder: Decodable, Equatable, Identifiable, Sendable {
        let relativePath: String
        let folderName: String
        let effectivePrefix: String
        let isPatternAutoDetected: Bool
        let knownPrefixes: [String]
        let detectedSeries: [Series]
        let mediaFileCount: Int
        let unnumberedFileCount: Int
        let nextSequencePreview: String
        var own: OwnSettings

        var id: String { relativePath }

        private enum CodingKeys: CodingKey {
            case relativePath, folderName, effectivePrefix, isPatternAutoDetected, knownPrefixes, detectedSeries
            case mediaFileCount, unnumberedFileCount, nextSequencePreview
        }

        init(from decoder: Decoder) throws {
            let values = try decoder.container(keyedBy: CodingKeys.self)
            relativePath = try values.decode(String.self, forKey: .relativePath)
            folderName = try values.decode(String.self, forKey: .folderName)
            effectivePrefix = try values.decode(String.self, forKey: .effectivePrefix)
            isPatternAutoDetected = try values.decode(Bool.self, forKey: .isPatternAutoDetected)
            knownPrefixes = try values.decode([String].self, forKey: .knownPrefixes)
            detectedSeries = try values.decode([Series].self, forKey: .detectedSeries)
            mediaFileCount = try values.decode(Int.self, forKey: .mediaFileCount)
            unnumberedFileCount = try values.decode(Int.self, forKey: .unnumberedFileCount)
            nextSequencePreview = try values.decode(String.self, forKey: .nextSequencePreview)
            own = try OwnSettings(from: decoder)
        }

        /// The names that the photos had before this one.
        var earlierPrefixes: [String] {
            knownPrefixes.filter { name in
                [effectivePrefix, folderName].allSatisfy { $0.caseInsensitiveCompare(name) != .orderedSame }
            }
        }
    }

    struct Folder: Decodable, Equatable, Identifiable, Sendable {
        let id: String
        let folderPath: String
        let folderName: String
        let customPrefix: String
        let effectiveDirectPrefix: String
        let isDirectPatternAutoDetected: Bool
        let directNextSequencePreview: String
        let directFileCount: Int
        let directUnnumberedCount: Int
        /// Where the new photos go by themselves, by the word of their names. Empty for those that stay.
        let rememberedFolders: [String: String]
        var discoveredSubfolders: [Subfolder]
        var settings: Settings

        private enum CodingKeys: CodingKey {
            case id, folderPath, folderName, customPrefix, effectiveDirectPrefix, isDirectPatternAutoDetected
            case directNextSequencePreview, directFileCount, directUnnumberedCount, discoveredSubfolders, rememberedFolders
        }

        init(from decoder: Decoder) throws {
            let values = try decoder.container(keyedBy: CodingKeys.self)
            id = try values.decode(String.self, forKey: .id)
            folderPath = try values.decode(String.self, forKey: .folderPath)
            folderName = try values.decode(String.self, forKey: .folderName)
            customPrefix = try values.decode(String.self, forKey: .customPrefix)
            effectiveDirectPrefix = try values.decode(String.self, forKey: .effectiveDirectPrefix)
            isDirectPatternAutoDetected = try values.decode(Bool.self, forKey: .isDirectPatternAutoDetected)
            directNextSequencePreview = try values.decode(String.self, forKey: .directNextSequencePreview)
            directFileCount = try values.decode(Int.self, forKey: .directFileCount)
            directUnnumberedCount = try values.decode(Int.self, forKey: .directUnnumberedCount)
            rememberedFolders = try values.decode([String: String].self, forKey: .rememberedFolders)
            discoveredSubfolders = try values.decode([Subfolder].self, forKey: .discoveredSubfolders)
            settings = try Settings(from: decoder)
        }

        var namesSubfolders: Bool { settings.targetMode == .subfolders }

        func path(_ relative: String) -> String {
            relative.isEmpty ? folderPath : (folderPath as NSString).appendingPathComponent(relative)
        }
    }

    /// A file that Verso renamed, moved or put in the Trash.
    struct Activity: Decodable, Equatable, Identifiable, Sendable {
        enum Kind: String, Decodable, Sendable {
            case rename
            case move
            case trash
            case folder
        }

        let id: String
        let kind: Kind?
        let originalDirectory: String?
        let originalFilename: String
        let newFilename: String
        let timestamp: String
        let destinationPath: String

        var name: String { kind == .trash ? originalFilename : newFilename }
        var date: Date? { try? Date(timestamp, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)) }
        /// The folder it left, when it is another one.
        var previousFolder: String? { originalDirectory.map { ($0 as NSString).lastPathComponent } }
    }

    var rules: [Folder]
    let recentActivity: [Activity]
}
