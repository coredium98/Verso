import Foundation

/// Explicit outcome code for a file evaluation. Never derived from UI text.
public enum RenameActionKind: String, Codable, Sendable {
    case renamed
    case skipped
    case failed
}

/// Explicit reason code when a file is skipped. Never derived from UI text.
public enum SkipReasonCode: String, Codable, Sendable, Equatable {
    case rulePaused
    case subfolderPaused
    case rootFileIgnoredInSubfolderMode
    case nestedDepthExceeded
    case hiddenOrTemporaryFile
    case unsupportedMediaKind
    case alreadyMatchesActivePrefix
    case alreadyMatchesPriorBatchPrefix
    case protectedBaselineFile
    case writeInProgress
}

/// Explicit error code when a rename fails on disk.
public enum RenameFailureCode: String, Codable, Sendable, Equatable {
    case sourceMissing
    case destinationCollision
    case fileSystemMoveError
}

/// Audit record describing a rename operation executed or simulated by Verso.
public struct RenameRecord: Codable, Sendable, Equatable, Identifiable {
    public var id: UUID
    public var ruleID: UUID
    public var directoryPath: String
    public var originalFilename: String
    public var newFilename: String
    public var appliedPrefix: String
    public var sequenceNumber: Int
    public var timestamp: Date
    public var batchID: UUID?

    public init(
        id: UUID = UUID(),
        ruleID: UUID,
        directoryPath: String,
        originalFilename: String,
        newFilename: String,
        appliedPrefix: String,
        sequenceNumber: Int,
        timestamp: Date = Date(),
        batchID: UUID? = nil
    ) {
        self.id = id
        self.ruleID = ruleID
        self.directoryPath = directoryPath
        self.originalFilename = originalFilename
        self.newFilename = newFilename
        self.appliedPrefix = appliedPrefix
        self.sequenceNumber = sequenceNumber
        self.timestamp = timestamp
        self.batchID = batchID
    }

    public var destinationPath: String {
        URL(fileURLWithPath: directoryPath).appendingPathComponent(newFilename).path
    }
}

public enum RenameHistory {
    public static let maxRecords = 10_000

    /// Drops the oldest records. The latest action is always kept whole, so it can be undone.
    public static func trim(_ records: inout [RenameRecord], limit: Int = maxRecords) {
        guard records.count > limit else { return }
        var kept = limit
        if let latest = records.first?.batchID,
           let end = records.lastIndex(where: { $0.batchID == latest }) {
            kept = max(kept, end + 1)
        }
        records.removeSubrange(min(kept, records.count)...)
    }
}
