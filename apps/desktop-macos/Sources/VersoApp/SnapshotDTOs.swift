import Foundation
import VersoCore
import VersoMetadata

struct DetectedSeriesDTO: Codable, Sendable {
    let prefix: String
    let separator: String
    let zeroPadDigits: Int
    let fileCount: Int
    let minNumber: Int
    let maxNumber: Int
}

struct DiscoveredSubfolderDTO: Codable, Sendable {
    let relativePath: String
    let folderName: String
    let effectivePrefix: String
    let customPrefix: String
    let detectedPrefix: String?
    let isPatternAutoDetected: Bool
    let isPaused: Bool
    let counterScopeOverride: CounterScope?
    let knownPrefixes: [String]
    let detectedSeries: [DetectedSeriesDTO]
    let mediaFileCount: Int
    let unnumberedFileCount: Int
    let nextSequencePreview: String
}

struct FolderRuleDTO: Codable, Sendable {
    let id: String
    let folderPath: String
    let folderName: String
    let isEnabled: Bool
    let needsPermission: Bool
    let targetMode: RuleTargetMode
    let customPrefix: String
    let effectiveDirectPrefix: String
    let directDetectedPrefix: String?
    let isDirectPatternAutoDetected: Bool
    let separator: String
    let zeroPadDigits: Int
    let counterScope: CounterScope
    let mediaFilter: MediaFilterMode
    let lowercaseExtension: Bool
    let includeNestedSubfolders: Bool
    let autoNormalizeSubfolders: Bool
    let knownPrefixes: [String]
    let directNextSequencePreview: String
    let rootInboxCount: Int
    let discoveredSubfolders: [DiscoveredSubfolderDTO]
}

struct RenameRecordDTO: Codable, Sendable {
    let id: String
    let ruleID: String
    let directoryPath: String
    let originalFilename: String
    let newFilename: String
    let appliedPrefix: String
    let sequenceNumber: Int
    let timestamp: String
    let destinationPath: String
    let batchID: String?
}

struct AppSnapshotDTO: Codable, Sendable {
    let version: String
    let isGloballyPaused: Bool
    let launchAtLoginEnabled: Bool
    let showMenuBarExtra: Bool
    let uiLanguage: String
    let lastError: String?
    let rules: [FolderRuleDTO]
    let recentActivity: [RenameRecordDTO]
}

struct UpdateRulePayloadDTO: Codable, Sendable {
    let ruleID: String
    let isEnabled: Bool?
    let targetMode: RuleTargetMode?
    let customPrefix: String?
    let separator: String?
    let zeroPadDigits: Int?
    let counterScope: CounterScope?
    let mediaFilter: MediaFilterMode?
    let lowercaseExtension: Bool?
    let includeNestedSubfolders: Bool?
    let autoNormalizeSubfolders: Bool?
}

struct SetSubfolderOverridePayloadDTO: Codable, Sendable {
    let ruleID: String
    let relativePath: String
    let customPrefix: String
    let isPaused: Bool
    let counterScopeOverride: CounterScope?
}

/// UI commands triggered from native macOS Menu Bar or Finder Drag-and-Drop and forwarded to the active workbench window.
struct NativeMenuActionEventDTO: Codable, Sendable {
    let action: String
    let addedRuleID: String?
}

struct WhitespaceCleanupSampleDTO: Codable, Sendable {
    let originalFilename: String
    let cleanedFilename: String
}

struct WhitespaceCategorySummaryDTO: Codable, Sendable {
    let kind: String
    let fileCount: Int
    let sample: WhitespaceCleanupSampleDTO
}

struct WhitespaceCleanupPreviewDTO: Codable, Sendable {
    let totalFiles: Int
    let affectedDirectories: Int
    let categories: [WhitespaceCategorySummaryDTO]
    let samples: [WhitespaceCleanupSampleDTO]
}

struct SeriesActionPayloadDTO: Codable, Sendable {
    let ruleID: String
    let relativeSubfolderPath: String
    let mode: String
    let sourcePrefix: String?
    let sourceSeparator: String?
    let targetPrefix: String
}

struct SeriesRenameSampleDTO: Codable, Sendable {
    let originalFilename: String
    let newFilename: String
}

struct SeriesActionPreviewDTO: Codable, Sendable {
    let totalFiles: Int
    let samples: [SeriesRenameSampleDTO]
}

struct CapitalizationSampleDTO: Codable, Sendable {
    let original: String
    let capitalized: String
}

struct CapitalizationPreviewDTO: Codable, Sendable {
    let totalFolders: Int
    let totalFiles: Int
    let folderSamples: [CapitalizationSampleDTO]
    let fileSamples: [CapitalizationSampleDTO]
}

struct NumberExistingPreviewDTO: Codable, Sendable {
    let totalFiles: Int
    let affectedDirectories: Int
    let samples: [SeriesRenameSampleDTO]
}

struct InboxGroupDTO: Codable, Sendable {
    let normalizedKeyword: String
    let displayKeyword: String
    let filenames: [String]
    let suggestedExistingSubfolder: String?
    let suggestedNewFolderName: String
}

struct RootInboxPreviewDTO: Codable, Sendable {
    let totalFiles: Int
    let groups: [InboxGroupDTO]
    let availableSubfolders: [String]
    let suggestedNoisePrefix: String?
    let ignoredRootPrefixes: [String]
}

struct InboxRoutingDecisionDTO: Codable, Sendable {
    let normalizedKeyword: String
    let filenames: [String]
    let mode: String // "moveToExisting" | "createAndMove" | "skip"
    let targetSubfolder: String
    let rememberRoute: Bool
}

struct ApplyInboxRoutingPayloadDTO: Codable, Sendable {
    let ruleID: String
    let decisions: [InboxRoutingDecisionDTO]
}

struct ApplyMetadataBatchPayloadDTO: Codable, Sendable {
    let filePaths: [String]
    let patch: MediaMetadataPatch
    /// Requests that share it are undone together.
    let undoGroupID: String?
}

struct ApplyMetadataBatchResultDTO: Codable, Sendable {
    let updatedCount: Int
    let failedCount: Int
    let firstError: String?
    /// Translated by the interface. `firstError` keeps the technical detail.
    var firstErrorCode: String?
    let canUndoMetadata: Bool
    var updatedItems: [MediaMetadataSummary] = []
}

struct UndoLatestActionResultDTO: Encodable, Sendable {
    /// `none`, `rename` or `metadata`.
    let kind: String
    var snapshot: AppSnapshotDTO?
    var metadata: ApplyMetadataBatchResultDTO?
}

struct MediaMetadataBatchEventDTO: Codable, Sendable {
    let ruleID: String
    let items: [MediaMetadataSummary]
    let isComplete: Bool
}

struct PlaceSuggestionDTO: Codable, Sendable {
    let id: String
    let label: String
    let city: String
    let state: String
    let country: String
    let sublocation: String?
    let latitude: Double
    let longitude: Double
    let source: String
}

struct FaceApprovalItemDTO: Codable, Sendable {
    let filePath: String
    let faceRegion: FaceRegion
}

struct ApproveFaceSuggestionsPayloadDTO: Codable, Sendable {
    let approvals: [FaceApprovalItemDTO]
    let undoGroupID: String?
}

struct AIIndexProgressEventDTO: Codable, Sendable, Equatable {
    var isIndexing: Bool
    var isPaused: Bool
    var processedCount: Int
    var totalCount: Int
    var currentFilename: String?
}
