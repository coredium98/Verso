import Foundation

/// Summary of a single sequential lot/series detected inside a directory.
public struct DetectedSeries: Codable, Sendable, Equatable {
    public let prefix: String
    public let separator: String
    public let zeroPadDigits: Int
    public let fileCount: Int
    public let minNumber: Int
    public let maxNumber: Int

    public init(
        prefix: String,
        separator: String,
        zeroPadDigits: Int,
        fileCount: Int,
        minNumber: Int,
        maxNumber: Int
    ) {
        self.prefix = prefix
        self.separator = separator
        self.zeroPadDigits = zeroPadDigits
        self.fileCount = fileCount
        self.minNumber = minNumber
        self.maxNumber = maxNumber
    }
}

/// Pattern automatically inferred from existing media files inside a directory.
public struct DetectedFolderPattern: Codable, Sendable, Equatable {
    public let prefix: String
    public let separator: String
    public let zeroPadDigits: Int
    public let highestNumber: Int
    public let matchCount: Int
    public let allDetectedPrefixes: Set<String>
    public let detectedSeries: [DetectedSeries]

    public init(
        prefix: String,
        separator: String,
        zeroPadDigits: Int,
        highestNumber: Int,
        matchCount: Int,
        allDetectedPrefixes: Set<String>,
        detectedSeries: [DetectedSeries] = []
    ) {
        self.prefix = prefix
        self.separator = separator
        self.zeroPadDigits = zeroPadDigits
        self.highestNumber = highestNumber
        self.matchCount = matchCount
        self.allDetectedPrefixes = allDetectedPrefixes
        self.detectedSeries = detectedSeries
    }
}

/// Inspects existing filenames in a folder to infer the active naming pattern (prefix, separator, zero-padding, highest number).
public enum PatternDetector {
    /// Common camera and OS auto-generated prefixes that should not be mistaken for a user's catalog naming scheme.
    private static let ignoredDevicePrefixes: Set<String> = [
        "img", "dsc", "dscn", "dscf", "pxl", "dji", "mvi", "mov",
        "vid", "scan", "gopr", "gx", "screenshot", "cleanshot",
        "capture d'écran", "capture d’écran", "photo"
    ]

    private static let candidateSeparators = [" - ", "-", "_", ".", " "]

    private struct CandidateMatch {
        let prefix: String
        let separator: String
        let number: Int
        let digitCount: Int
        let hasLeadingZero: Bool
    }

    private struct GroupKey: Hashable {
        let lowerPrefix: String
        let separator: String
    }

    private struct GroupStats {
        var canonicalPrefix: String
        let separator: String
        var matchCount: Int
        var lowestNumber: Int
        var highestNumber: Int
        var zeroPadWidth: Int
    }

    /// Detects the dominant user naming pattern among `filenames` in a folder named `folderName`.
    public static func detect(
        filenames: [String],
        folderName: String,
        mediaFilter: MediaFilterMode = .photosAndVideos
    ) -> DetectedFolderPattern? {
        let lowerFolderName = folderName.lowercased()
        var groups: [GroupKey: GroupStats] = [:]

        for filename in filenames {
            if MediaKind.isHiddenOrTemporary(filename: filename) {
                continue
            }
            if !mediaFilter.matches(MediaKind.classify(filename: filename)) {
                continue
            }
            guard let match = extractTrailingSequence(from: filename) else {
                continue
            }

            let lowerPrefix = match.prefix.lowercased()
            // Ignore generic camera/scanner prefixes unless the folder itself is literally named that way.
            if ignoredDevicePrefixes.contains(lowerPrefix) && lowerPrefix != lowerFolderName {
                continue
            }

            let key = GroupKey(lowerPrefix: lowerPrefix, separator: match.separator)
            let padWidth = match.hasLeadingZero ? match.digitCount : 1

            if var existing = groups[key] {
                existing.matchCount += 1
                existing.lowestNumber = min(existing.lowestNumber, match.number)
                existing.highestNumber = max(existing.highestNumber, match.number)
                existing.zeroPadWidth = max(existing.zeroPadWidth, padWidth)
                groups[key] = existing
            } else {
                groups[key] = GroupStats(
                    canonicalPrefix: match.prefix,
                    separator: match.separator,
                    matchCount: 1,
                    lowestNumber: match.number,
                    highestNumber: match.number,
                    zeroPadWidth: padWidth
                )
            }
        }

        // Require >= 2 matching files for arbitrary prefixes, or >= 1 if it matches the folder's own name.
        let qualifying = groups.values.filter { stat in
            stat.matchCount >= 2 || stat.canonicalPrefix.lowercased() == lowerFolderName
        }

        let sortedStats = qualifying.sorted { lhs, rhs in
            if lhs.matchCount != rhs.matchCount {
                return lhs.matchCount > rhs.matchCount
            }
            if lhs.highestNumber != rhs.highestNumber {
                return lhs.highestNumber > rhs.highestNumber
            }
            return lhs.canonicalPrefix.localizedStandardCompare(rhs.canonicalPrefix) == .orderedAscending
        }

        guard let winner = sortedStats.first else {
            return nil
        }

        let seriesList = sortedStats.map { stat in
            DetectedSeries(
                prefix: stat.canonicalPrefix,
                separator: stat.separator,
                zeroPadDigits: max(1, min(6, stat.zeroPadWidth)),
                fileCount: stat.matchCount,
                minNumber: stat.lowestNumber,
                maxNumber: stat.highestNumber
            )
        }

        let allPrefixes = Set(sortedStats.map(\.canonicalPrefix))
        return DetectedFolderPattern(
            prefix: winner.canonicalPrefix,
            separator: winner.separator,
            zeroPadDigits: max(1, min(6, winner.zeroPadWidth)),
            highestNumber: winner.highestNumber,
            matchCount: winner.matchCount,
            allDetectedPrefixes: allPrefixes,
            detectedSeries: seriesList
        )
    }

    private static func extractTrailingSequence(from filename: String) -> CandidateMatch? {
        let stem = (filename as NSString).deletingPathExtension
        guard !stem.isEmpty else { return nil }

        // Scan backward for 1..6 trailing ASCII digits.
        var idx = stem.endIndex
        var digitCount = 0
        while idx > stem.startIndex {
            let prev = stem.index(before: idx)
            guard let ascii = stem[prev].asciiValue, ascii >= 48 && ascii <= 57 else {
                break
            }
            idx = prev
            digitCount += 1
            if digitCount > 6 {
                return nil
            }
        }

        guard digitCount >= 1 else { return nil }
        let digitSubstring = String(stem[idx...])
        guard let value = Int(digitSubstring), value > 0 else { return nil }

        let beforeDigits = String(stem[..<idx])
        guard !beforeDigits.isEmpty else { return nil }

        for sep in candidateSeparators {
            if beforeDigits.hasSuffix(sep) {
                let rawPrefix = String(beforeDigits.dropLast(sep.count))
                let sanitized = FilenameSanitizer.sanitizePrefix(rawPrefix)
                guard !sanitized.isEmpty else { continue }
                return CandidateMatch(
                    prefix: sanitized,
                    separator: sep,
                    number: value,
                    digitCount: digitCount,
                    hasLeadingZero: digitCount > 1 && digitSubstring.hasPrefix("0")
                )
            }
        }

        return nil
    }
}
