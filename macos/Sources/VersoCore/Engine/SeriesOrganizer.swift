import Foundation

public struct PlannedSeriesRename: Sendable, Equatable {
    public let directoryPath: String
    public let originalFilename: String
    public let newFilename: String
    public let appliedPrefix: String
    public let sequenceNumber: Int

    public init(
        directoryPath: String,
        originalFilename: String,
        newFilename: String,
        appliedPrefix: String,
        sequenceNumber: Int
    ) {
        self.directoryPath = directoryPath
        self.originalFilename = originalFilename
        self.newFilename = newFilename
        self.appliedPrefix = appliedPrefix
        self.sequenceNumber = sequenceNumber
    }
}

/// Pure planner for renaming a single detected series or unifying multiple series inside one directory.
public enum SeriesOrganizer {
    /// Plans renaming all files belonging to `(sourcePrefix, sourceSeparator)` into `(targetPrefix, targetSeparator)`.
    /// Preserves original numbers when `targetPrefix` is unused; appends after existing max when merging into an existing series.
    public static func planRenameSeries(
        directoryPath: String,
        filenames: [String],
        sourcePrefix: String,
        sourceSeparator: String,
        targetPrefix: String,
        targetSeparator: String,
        zeroPadDigits: Int,
        lowercaseExtension: Bool
    ) -> [PlannedSeriesRename] {
        let cleanTarget = FilenameSanitizer.sanitizePrefix(targetPrefix)
        let cleanSep = FilenameSanitizer.sanitizeSeparator(targetSeparator)
        guard !cleanTarget.isEmpty else { return [] }

        if sourcePrefix == cleanTarget && sourceSeparator == cleanSep {
            return []
        }

        var reserved = Set(filenames.map { $0.lowercased() })
        var targetExistingMax = 0
        for file in filenames {
            if let parsed = FilenameParser.parse(filename: file, prefix: cleanTarget, separator: cleanSep) {
                targetExistingMax = max(targetExistingMax, parsed.sequenceNumber)
            }
        }

        let matches: [(filename: String, seq: Int)] = filenames
            .compactMap { file -> (String, Int)? in
                guard !MediaKind.isHiddenOrTemporary(filename: file) else { return nil }
                guard let parsed = FilenameParser.parse(filename: file, prefix: sourcePrefix, separator: sourceSeparator) else {
                    return nil
                }
                return (file, parsed.sequenceNumber)
            }
            .sorted { lhs, rhs in
                if lhs.seq != rhs.seq {
                    return lhs.seq < rhs.seq
                }
                return lhs.filename.localizedStandardCompare(rhs.filename) == .orderedAscending
            }

        guard !matches.isEmpty else { return [] }

        let mergingIntoExistingTarget = targetExistingMax > 0
            && sourcePrefix.caseInsensitiveCompare(cleanTarget) != .orderedSame

        var nextCursor = targetExistingMax + 1
        var plans: [PlannedSeriesRename] = []

        for item in matches {
            let ext = formatExtension(of: item.filename, lowercase: lowercaseExtension)
            var candidateSeq = mergingIntoExistingTarget ? nextCursor : item.seq
            var candidateName = buildFilename(
                prefix: cleanTarget,
                separator: cleanSep,
                number: candidateSeq,
                zeroPadDigits: zeroPadDigits,
                ext: ext
            )

            // Guard against APFS case-insensitive collisions (unless renaming in-place case-only).
            let sameCaseInsensitive = candidateName.caseInsensitiveCompare(item.filename) == .orderedSame
            while !sameCaseInsensitive && reserved.contains(candidateName.lowercased()) {
                candidateSeq = max(candidateSeq + 1, nextCursor)
                candidateName = buildFilename(
                    prefix: cleanTarget,
                    separator: cleanSep,
                    number: candidateSeq,
                    zeroPadDigits: zeroPadDigits,
                    ext: ext
                )
            }

            if candidateName == item.filename {
                continue
            }

            reserved.insert(candidateName.lowercased())
            nextCursor = max(nextCursor, candidateSeq + 1)

            plans.append(
                PlannedSeriesRename(
                    directoryPath: directoryPath,
                    originalFilename: item.filename,
                    newFilename: candidateName,
                    appliedPrefix: cleanTarget,
                    sequenceNumber: candidateSeq
                )
            )
        }

        return plans
    }

    /// Combines all detected series inside a directory into one unified sequence under `(targetPrefix, targetSeparator)`.
    /// Files already matching `(targetPrefix, targetSeparator)` keep their existing names and numbers; all other series continue sequentially after them.
    public static func planCombineAllSeries(
        directoryPath: String,
        filenames: [String],
        folderName: String,
        mediaFilter: MediaFilterMode,
        targetPrefix: String,
        targetSeparator: String,
        zeroPadDigits: Int,
        lowercaseExtension: Bool
    ) -> [PlannedSeriesRename] {
        let cleanTarget = FilenameSanitizer.sanitizePrefix(targetPrefix)
        let cleanSep = FilenameSanitizer.sanitizeSeparator(targetSeparator)
        guard !cleanTarget.isEmpty else { return [] }

        guard let detected = PatternDetector.detect(
            filenames: filenames,
            folderName: folderName,
            mediaFilter: mediaFilter
        ) else {
            return []
        }

        var reserved = Set(filenames.map { $0.lowercased() })
        var targetMax = 0
        for file in filenames {
            if let parsed = FilenameParser.parse(filename: file, prefix: cleanTarget, separator: cleanSep) {
                targetMax = max(targetMax, parsed.sequenceNumber)
            }
        }

        // Collect files from every detected series that is not already in `(cleanTarget, cleanSep)`.
        var toMove: [(seriesOrder: Int, seq: Int, filename: String)] = []
        var seenFiles = Set<String>()

        for (seriesIdx, series) in detected.detectedSeries.enumerated() {
            let isAlreadyTarget =
                series.prefix.caseInsensitiveCompare(cleanTarget) == .orderedSame
                && series.separator == cleanSep
            if isAlreadyTarget {
                continue
            }

            for file in filenames {
                guard !seenFiles.contains(file),
                      !MediaKind.isHiddenOrTemporary(filename: file),
                      let parsed = FilenameParser.parse(filename: file, prefix: series.prefix, separator: series.separator) else {
                    continue
                }
                seenFiles.insert(file)
                toMove.append((seriesIdx, parsed.sequenceNumber, file))
            }
        }

        toMove.sort { lhs, rhs in
            if lhs.seriesOrder != rhs.seriesOrder {
                return lhs.seriesOrder < rhs.seriesOrder
            }
            if lhs.seq != rhs.seq {
                return lhs.seq < rhs.seq
            }
            return lhs.filename.localizedStandardCompare(rhs.filename) == .orderedAscending
        }

        var nextCursor = targetMax + 1
        var plans: [PlannedSeriesRename] = []

        for item in toMove {
            let ext = formatExtension(of: item.filename, lowercase: lowercaseExtension)
            var seq = nextCursor
            var candidateName = buildFilename(
                prefix: cleanTarget,
                separator: cleanSep,
                number: seq,
                zeroPadDigits: zeroPadDigits,
                ext: ext
            )

            while reserved.contains(candidateName.lowercased()) {
                seq += 1
                candidateName = buildFilename(
                    prefix: cleanTarget,
                    separator: cleanSep,
                    number: seq,
                    zeroPadDigits: zeroPadDigits,
                    ext: ext
                )
            }

            reserved.insert(candidateName.lowercased())
            nextCursor = seq + 1

            plans.append(
                PlannedSeriesRename(
                    directoryPath: directoryPath,
                    originalFilename: item.filename,
                    newFilename: candidateName,
                    appliedPrefix: cleanTarget,
                    sequenceNumber: seq
                )
            )
        }

        return plans
    }

    private static func formatExtension(of filename: String, lowercase: Bool) -> String {
        let ext = (filename as NSString).pathExtension
        guard !ext.isEmpty else { return "" }
        return lowercase ? ext.lowercased() : ext
    }

    private static func buildFilename(
        prefix: String,
        separator: String,
        number: Int,
        zeroPadDigits: Int,
        ext: String
    ) -> String {
        let formattedSeq = SequencePlanner.formatSequence(number, zeroPadDigits: zeroPadDigits)
        return ext.isEmpty ? "\(prefix)\(separator)\(formattedSeq)" : "\(prefix)\(separator)\(formattedSeq).\(ext)"
    }
}
