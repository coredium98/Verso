import Foundation

public struct PlannedAutoRoute: Sendable, Equatable {
    public let filename: String
    public let normalizedKeyword: String
    public let targetRelativeSubfolder: String

    public init(filename: String, normalizedKeyword: String, targetRelativeSubfolder: String) {
        self.filename = filename
        self.normalizedKeyword = normalizedKeyword
        self.targetRelativeSubfolder = targetRelativeSubfolder
    }
}

public struct PendingInboxGroup: Codable, Sendable, Equatable {
    public let normalizedKeyword: String
    public let displayKeyword: String
    public let filenames: [String]
    public let suggestedExistingSubfolder: String?
    public let suggestedNewFolderName: String

    public init(
        normalizedKeyword: String,
        displayKeyword: String,
        filenames: [String],
        suggestedExistingSubfolder: String?,
        suggestedNewFolderName: String
    ) {
        self.normalizedKeyword = normalizedKeyword
        self.displayKeyword = displayKeyword
        self.filenames = filenames
        self.suggestedExistingSubfolder = suggestedExistingSubfolder
        self.suggestedNewFolderName = suggestedNewFolderName
    }
}

public struct RootInboxPlan: Sendable, Equatable {
    public let autoRoutes: [PlannedAutoRoute]
    public let pendingGroups: [PendingInboxGroup]

    public init(autoRoutes: [PlannedAutoRoute], pendingGroups: [PendingInboxGroup]) {
        self.autoRoutes = autoRoutes
        self.pendingGroups = pendingGroups
    }
}

/// Pure, deterministic keyword extraction and subfolder matching for media dropped directly into a watched parent folder.
public enum InboxRouter {
    /// Common browser/extension download prefixes to strip before extracting the meaningful keyword.
    private static let noisePrefixes = [
        "imageye___-_",
        "imageye__-_",
        "imageye_-_",
        "imageye_-",
        "imageye_",
        "imageye-",
        "imageye ",
    ]

    /// Extracts a clean human-readable keyword from a raw downloaded filename (e.g. "imageye___-_benjibachman (1).jpg" -> "benjibachman").
    public static func extractDisplayKeyword(from filename: String) -> String {
        let stem = (filename as NSString).deletingPathExtension
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard !stem.isEmpty else { return "" }

        var working = stem
        let lower = working.lowercased()
        for prefix in noisePrefixes {
            if lower.hasPrefix(prefix) {
                working = String(working.dropFirst(prefix.count))
                break
            }
        }

        // Strip trailing duplicate copy markers like " (1)", "(2)", " copy", " copy 2".
        working = stripTrailingCopyMarkers(working)
        // Strip trailing numeric sequence suffix like "-1", "_02", " 3" when preceded by non-empty text.
        working = stripTrailingSequenceNumber(working)

        let trimmed = working.trimmingCharacters(in: CharacterSet(charactersIn: " -_.\t"))
        let sanitized = FilenameSanitizer.sanitizePrefix(trimmed)
        return sanitized.isEmpty ? FilenameSanitizer.sanitizePrefix(stem) : sanitized
    }

    /// Normalizes a keyword or folder name to lowercase alphanumeric characters for fuzzy matching (e.g. "benji.bachman" == "BenjiBachman").
    public static func normalizeForMatching(_ value: String) -> String {
        let lowered = value.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: .current)
        return String(lowered.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) })
    }

    /// Finds the best matching existing subfolder for a given normalized keyword, or `nil` if none matches cleanly.
    public static func matchExistingSubfolder(
        normalizedKeyword: String,
        existingSubfolders: [String]
    ) -> String? {
        guard !normalizedKeyword.isEmpty else { return nil }

        // 1. Exact normalized match on the subfolder's leaf name (highest confidence).
        for rel in existingSubfolders {
            let leaf = URL(fileURLWithPath: rel).lastPathComponent
            if normalizeForMatching(leaf) == normalizedKeyword {
                return rel
            }
        }

        // 2. Unique prefix/contains match when keyword is at least 4 characters.
        if normalizedKeyword.count >= 4 {
            let candidates = existingSubfolders.filter { rel in
                let leafNorm = normalizeForMatching(URL(fileURLWithPath: rel).lastPathComponent)
                return !leafNorm.isEmpty && (leafNorm.contains(normalizedKeyword) || normalizedKeyword.contains(leafNorm))
            }
            if candidates.count == 1 {
                return candidates[0]
            }
        }

        return nil
    }

    /// Classifies root media files into automatic confirmed routes and grouped pending triage suggestions.
    public static func planRootInbox(
        rootFilenames: [String],
        existingSubfolders: [String],
        savedRoutes: [String: String],
        mediaFilter: MediaFilterMode = .photosAndVideos
    ) -> RootInboxPlan {
        let existingSet = Set(existingSubfolders.map { $0.lowercased() })
        let sortedFiles = rootFilenames.sorted { $0.localizedStandardCompare($1) == .orderedAscending }

        var autoRoutes: [PlannedAutoRoute] = []
        var groupedFiles: [String: (display: String, files: [String])] = [:]
        var groupOrder: [String] = []

        for file in sortedFiles {
            guard !MediaKind.isHiddenOrTemporary(filename: file) else { continue }
            guard mediaFilter.matches(MediaKind.classify(filename: file)) else { continue }

            let display = extractDisplayKeyword(from: file)
            let normalized = normalizeForMatching(display)
            guard !normalized.isEmpty else { continue }

            if let savedTarget = savedRoutes[normalized],
               existingSet.contains(savedTarget.lowercased()) {
                autoRoutes.append(
                    PlannedAutoRoute(
                        filename: file,
                        normalizedKeyword: normalized,
                        targetRelativeSubfolder: savedTarget
                    )
                )
                continue
            }

            if var existing = groupedFiles[normalized] {
                existing.files.append(file)
                groupedFiles[normalized] = existing
            } else {
                groupedFiles[normalized] = (display, [file])
                groupOrder.append(normalized)
            }
        }

        let pendingGroups: [PendingInboxGroup] = groupOrder.compactMap { normKey in
            guard let entry = groupedFiles[normKey] else { return nil }
            let matched = matchExistingSubfolder(
                normalizedKeyword: normKey,
                existingSubfolders: existingSubfolders
            )
            let suggestedNew = CapitalizationPlanner.normalizeFolderName(entry.display)
            return PendingInboxGroup(
                normalizedKeyword: normKey,
                displayKeyword: entry.display,
                filenames: entry.files,
                suggestedExistingSubfolder: matched,
                suggestedNewFolderName: suggestedNew
            )
        }

        return RootInboxPlan(autoRoutes: autoRoutes, pendingGroups: pendingGroups)
    }

    private static func stripTrailingCopyMarkers(_ text: String) -> String {
        var result = text.trimmingCharacters(in: .whitespacesAndNewlines)
        while result.hasSuffix(")") {
            guard let openIdx = result.lastIndex(of: "(") else { break }
            let inside = result[result.index(after: openIdx)..<result.index(before: result.endIndex)]
            if !inside.isEmpty && inside.allSatisfy(\.isNumber) {
                result = String(result[..<openIdx]).trimmingCharacters(in: .whitespacesAndNewlines)
            } else {
                break
            }
        }
        return result
    }

    private static func stripTrailingSequenceNumber(_ text: String) -> String {
        var idx = text.endIndex
        var digits = 0
        while idx > text.startIndex {
            let prev = text.index(before: idx)
            guard let ascii = text[prev].asciiValue, ascii >= 48 && ascii <= 57 else { break }
            idx = prev
            digits += 1
            if digits > 6 { return text }
        }
        guard digits >= 1, idx > text.startIndex else { return text }
        let before = String(text[..<idx])
        for sep in [" - ", "-", "_", ".", " "] {
            if before.hasSuffix(sep) {
                let candidate = String(before.dropLast(sep.count))
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                if candidate.count >= 2 {
                    return candidate
                }
            }
        }
        return text
    }
}
