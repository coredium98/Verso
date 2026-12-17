import Foundation

public enum WhitespaceIssueKind: String, Codable, Sendable, Hashable, CaseIterable {
    case leading
    case trailing
    case doubleSpaces
}

public struct WhitespaceCleanupAnalysis: Sendable, Equatable {
    public let cleanedFilename: String
    public let detectedKinds: Set<WhitespaceIssueKind>

    public init(cleanedFilename: String, detectedKinds: Set<WhitespaceIssueKind>) {
        self.cleanedFilename = cleanedFilename
        self.detectedKinds = detectedKinds
    }
}

public struct PlannedWhitespaceCleanup: Codable, Sendable, Equatable {
    public let directoryPath: String
    public let originalFilename: String
    public let cleanedFilename: String
    public let kinds: Set<WhitespaceIssueKind>

    public init(
        directoryPath: String,
        originalFilename: String,
        cleanedFilename: String,
        kinds: Set<WhitespaceIssueKind> = []
    ) {
        self.directoryPath = directoryPath
        self.originalFilename = originalFilename
        self.cleanedFilename = cleanedFilename
        self.kinds = kinds
    }
}

/// Pure planner that strips leading/trailing spaces and collapses repeated spaces in filenames without risking collisions.
public enum WhitespaceCleaner {
    /// Analyzes stray whitespace in a filename and computes the cleaned result for the requested `allowedKinds`.
    public static func analyze(
        _ filename: String,
        allowedKinds: Set<WhitespaceIssueKind> = Set(WhitespaceIssueKind.allCases)
    ) -> WhitespaceCleanupAnalysis {
        if MediaKind.isHiddenOrTemporary(filename: filename) {
            return WhitespaceCleanupAnalysis(cleanedFilename: filename, detectedKinds: [])
        }

        let ns = filename as NSString
        let rawExt = ns.pathExtension
        let trimmedExt = rawExt.trimmingCharacters(in: .whitespacesAndNewlines)
        let rawStem = rawExt.isEmpty ? filename : ns.deletingPathExtension

        let fullyTrimmedStem = rawStem.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !fullyTrimmedStem.isEmpty else {
            return WhitespaceCleanupAnalysis(cleanedFilename: filename, detectedKinds: [])
        }

        var detected: Set<WhitespaceIssueKind> = []

        let leadingPrefix = String(rawStem.prefix { $0.isWhitespace })
        if !leadingPrefix.isEmpty {
            detected.insert(.leading)
        }

        let trailingSuffix = String(rawStem.reversed().prefix { $0.isWhitespace }.reversed())
        if !trailingSuffix.isEmpty || rawExt != trimmedExt {
            detected.insert(.trailing)
        }

        // Check for duplicate spaces or tabs strictly inside the trimmed core of the stem.
        var coreCollapsed = ""
        coreCollapsed.reserveCapacity(fullyTrimmedStem.count)
        var previousWasSpace = false
        var foundDoubleOrTab = false
        for ch in fullyTrimmedStem {
            if ch == " " || ch == "\t" {
                if ch == "\t" || previousWasSpace {
                    foundDoubleOrTab = true
                }
                if !previousWasSpace {
                    coreCollapsed.append(" ")
                    previousWasSpace = true
                }
            } else {
                coreCollapsed.append(ch)
                previousWasSpace = false
            }
        }
        if foundDoubleOrTab {
            detected.insert(.doubleSpaces)
        }

        let keptLeading = allowedKinds.contains(.leading) ? "" : leadingPrefix
        let keptTrailing = allowedKinds.contains(.trailing) ? "" : trailingSuffix
        let keptCore = allowedKinds.contains(.doubleSpaces) ? coreCollapsed : fullyTrimmedStem
        let keptExt = allowedKinds.contains(.trailing) ? trimmedExt : rawExt

        let rebuiltStem = keptLeading + keptCore + keptTrailing
        guard !rebuiltStem.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return WhitespaceCleanupAnalysis(cleanedFilename: filename, detectedKinds: [])
        }

        let rebuilt = keptExt.isEmpty ? rebuiltStem : "\(rebuiltStem).\(keptExt)"
        let appliedKinds = detected.intersection(allowedKinds)
        return WhitespaceCleanupAnalysis(
            cleanedFilename: rebuilt,
            detectedKinds: rebuilt == filename ? [] : appliedKinds
        )
    }

    /// Cleans all stray whitespace kinds from a single filename stem.
    public static func cleanFilename(_ filename: String) -> String {
        analyze(filename).cleanedFilename
    }

    /// Plans collision-safe whitespace cleanups for all regular filenames inside a directory.
    public static func planDirectoryCleanup(
        directoryPath: String,
        filenames: [String],
        allowedKinds: Set<WhitespaceIssueKind> = Set(WhitespaceIssueKind.allCases)
    ) -> [PlannedWhitespaceCleanup] {
        guard !allowedKinds.isEmpty else { return [] }

        var occupiedLower = Set(filenames.map { $0.lowercased() })
        let sorted = filenames.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        var planned: [PlannedWhitespaceCleanup] = []

        for name in sorted {
            let result = analyze(name, allowedKinds: allowedKinds)
            let cleaned = result.cleanedFilename
            guard cleaned != name else { continue }

            let oldLower = name.lowercased()
            let newLower = cleaned.lowercased()

            // Refuse to overwrite another existing file on case-insensitive APFS.
            if oldLower != newLower && occupiedLower.contains(newLower) {
                continue
            }

            occupiedLower.remove(oldLower)
            occupiedLower.insert(newLower)
            planned.append(
                PlannedWhitespaceCleanup(
                    directoryPath: directoryPath,
                    originalFilename: name,
                    cleanedFilename: cleaned,
                    kinds: result.detectedKinds
                )
            )
        }

        return planned
    }
}
