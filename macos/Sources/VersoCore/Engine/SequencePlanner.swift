import Foundation

public struct PlannedRename: Sendable, Equatable {
    public let ruleID: UUID
    public let directoryPath: String
    public let originalFilename: String
    public let newFilename: String
    public let appliedPrefix: String
    public let sequenceNumber: Int

    public init(
        ruleID: UUID,
        directoryPath: String,
        originalFilename: String,
        newFilename: String,
        appliedPrefix: String,
        sequenceNumber: Int
    ) {
        self.ruleID = ruleID
        self.directoryPath = directoryPath
        self.originalFilename = originalFilename
        self.newFilename = newFilename
        self.appliedPrefix = appliedPrefix
        self.sequenceNumber = sequenceNumber
    }
}

public struct PlannedSkip: Sendable, Equatable {
    public let filename: String
    public let reason: SkipReasonCode

    public init(filename: String, reason: SkipReasonCode) {
        self.filename = filename
        self.reason = reason
    }
}

public struct DirectoryRenamePlan: Sendable, Equatable {
    public let directoryPath: String
    public let activePrefix: String
    public let renames: [PlannedRename]
    public let skips: [PlannedSkip]

    public init(
        directoryPath: String,
        activePrefix: String,
        renames: [PlannedRename],
        skips: [PlannedSkip]
    ) {
        self.directoryPath = directoryPath
        self.activePrefix = activePrefix
        self.renames = renames
        self.skips = skips
    }
}

/// Pure, deterministic planning engine for sequential file renaming across folders and batch prefixes.
public enum SequencePlanner {
    /// Computes the relative path from `rootPath` to `targetDirectoryPath`, or `nil` if outside `rootPath`.
    /// Returns `""` when `targetDirectoryPath` equals `rootPath`.
    public static func relativeSubpath(rootPath: String, targetDirectoryPath: String) -> String? {
        let rootURL = URL(fileURLWithPath: rootPath).standardizedFileURL
        let targetURL = URL(fileURLWithPath: targetDirectoryPath).standardizedFileURL

        let rootComponents = rootURL.pathComponents
        let targetComponents = targetURL.pathComponents

        guard targetComponents.count >= rootComponents.count else {
            return nil
        }

        for index in rootComponents.indices {
            if rootComponents[index].caseInsensitiveCompare(targetComponents[index]) != .orderedSame {
                return nil
            }
        }

        let remaining = targetComponents.dropFirst(rootComponents.count)
        return remaining.joined(separator: "/")
    }

    /// Plans deterministic sequential renames for a single directory governed by `rule`.
    /// When `includeBaseline` is `true`, existing unnumbered baseline media files are also planned (used by explicit batch numbering).
    public static func planDirectory(
        rule: FolderRule,
        directoryPath: String,
        existingFilenames: [String],
        includeBaseline: Bool = false
    ) -> DirectoryRenamePlan {
        let standardizedDir = URL(fileURLWithPath: directoryPath).standardizedFileURL.path
        let folderDisplayName = URL(fileURLWithPath: standardizedDir).lastPathComponent

        guard let relPath = relativeSubpath(rootPath: rule.folderPath, targetDirectoryPath: standardizedDir) else {
            return DirectoryRenamePlan(directoryPath: standardizedDir, activePrefix: folderDisplayName, renames: [], skips: [])
        }

        if !rule.isEnabled {
            let skips = existingFilenames.map { PlannedSkip(filename: $0, reason: .rulePaused) }
            return DirectoryRenamePlan(directoryPath: standardizedDir, activePrefix: folderDisplayName, renames: [], skips: skips)
        }

        let activePrefix: String
        let effectiveSeparator: String
        let effectiveZeroPadDigits: Int
        let effectiveCounterScope: CounterScope
        var priorPrefixes: Set<String>
        let baselineFilenames: Set<String>

        let detectedPattern = PatternDetector.detect(
            filenames: existingFilenames,
            folderName: folderDisplayName,
            mediaFilter: rule.mediaFilter
        )

        switch rule.targetMode {
        case .directFolder:
            guard relPath.isEmpty else {
                return DirectoryRenamePlan(directoryPath: standardizedDir, activePrefix: folderDisplayName, renames: [], skips: [])
            }
            let explicitCustom = FilenameSanitizer.sanitizePrefix(rule.customPrefix)
            if !explicitCustom.isEmpty {
                activePrefix = explicitCustom
                effectiveSeparator = detectedPattern?.separator ?? rule.separator
                effectiveZeroPadDigits = max(rule.zeroPadDigits, detectedPattern?.zeroPadDigits ?? 1)
            } else if let detected = detectedPattern {
                activePrefix = detected.prefix
                effectiveSeparator = detected.separator
                effectiveZeroPadDigits = max(rule.zeroPadDigits, detected.zeroPadDigits)
            } else {
                activePrefix = rule.effectiveDirectPrefix
                effectiveSeparator = rule.separator
                effectiveZeroPadDigits = rule.zeroPadDigits
            }
            effectiveCounterScope = rule.counterScope
            priorPrefixes = rule.knownPrefixes
            baselineFilenames = rule.baselineFilenames

        case .subfolders:
            if relPath.isEmpty {
                let skips = existingFilenames.map { PlannedSkip(filename: $0, reason: .rootFileIgnoredInSubfolderMode) }
                return DirectoryRenamePlan(directoryPath: standardizedDir, activePrefix: folderDisplayName, renames: [], skips: skips)
            }
            let depth = relPath.split(separator: "/").count
            if depth > 1 && !rule.includeNestedSubfolders {
                let skips = existingFilenames.map { PlannedSkip(filename: $0, reason: .nestedDepthExceeded) }
                return DirectoryRenamePlan(directoryPath: standardizedDir, activePrefix: folderDisplayName, renames: [], skips: skips)
            }

            let override = rule.subfolderOverrides[relPath]
            if override?.isPaused == true {
                let skips = existingFilenames.map { PlannedSkip(filename: $0, reason: .subfolderPaused) }
                return DirectoryRenamePlan(directoryPath: standardizedDir, activePrefix: folderDisplayName, renames: [], skips: skips)
            }

            let sanitizedCustom = FilenameSanitizer.sanitizePrefix(override?.customPrefix ?? "")
            if !sanitizedCustom.isEmpty {
                activePrefix = sanitizedCustom
                effectiveSeparator = detectedPattern?.separator ?? rule.separator
                effectiveZeroPadDigits = max(rule.zeroPadDigits, detectedPattern?.zeroPadDigits ?? 1)
            } else if let detected = detectedPattern {
                activePrefix = detected.prefix
                effectiveSeparator = detected.separator
                effectiveZeroPadDigits = max(rule.zeroPadDigits, detected.zeroPadDigits)
            } else {
                activePrefix = FilenameSanitizer.sanitizePrefix(folderDisplayName)
                effectiveSeparator = rule.separator
                effectiveZeroPadDigits = rule.zeroPadDigits
            }
            effectiveCounterScope = override?.counterScopeOverride ?? rule.counterScope
            priorPrefixes = override?.knownPrefixes ?? []
            baselineFilenames = override?.baselineFilenames ?? []
        }

        if let detected = detectedPattern {
            priorPrefixes.formUnion(detected.allDetectedPrefixes)
        }

        var allTrackedPrefixes = priorPrefixes
        allTrackedPrefixes.insert(activePrefix)
        allTrackedPrefixes.insert(folderDisplayName)

        let otherPriorPrefixes = allTrackedPrefixes.filter {
            $0.caseInsensitiveCompare(activePrefix) != .orderedSame
        }

        // Determine highest existing sequence number across ALL extensions in this directory.
        var highestSequence = 0
        for name in existingFilenames {
            switch effectiveCounterScope {
            case .perPrefix:
                if let parsed = FilenameParser.parse(filename: name, prefix: activePrefix, separator: effectiveSeparator) {
                    highestSequence = max(highestSequence, parsed.sequenceNumber)
                }
            case .perFolder:
                if let parsed = FilenameParser.parseMatchingAny(
                    filename: name,
                    prefixes: allTrackedPrefixes,
                    separator: effectiveSeparator
                ) {
                    highestSequence = max(highestSequence, parsed.sequenceNumber)
                }
            }
        }

        // Track lowercase occupied names so we never collide even on case-insensitive APFS.
        var occupiedLowercased = Set(existingFilenames.map { $0.lowercased() })
        let baselineLowercased = Set(baselineFilenames.map { $0.lowercased() })

        // Sort files in natural Finder order for deterministic multi-file drop numbering.
        let sortedFilenames = existingFilenames.sorted {
            $0.localizedStandardCompare($1) == .orderedAscending
        }

        var renames: [PlannedRename] = []
        var skips: [PlannedSkip] = []
        var currentCounter = highestSequence

        for filename in sortedFilenames {
            if MediaKind.isHiddenOrTemporary(filename: filename) {
                skips.append(PlannedSkip(filename: filename, reason: .hiddenOrTemporaryFile))
                continue
            }

            if FilenameParser.parse(filename: filename, prefix: activePrefix, separator: effectiveSeparator) != nil {
                skips.append(PlannedSkip(filename: filename, reason: .alreadyMatchesActivePrefix))
                continue
            }

            if FilenameParser.parseMatchingAny(filename: filename, prefixes: otherPriorPrefixes, separator: effectiveSeparator) != nil {
                skips.append(PlannedSkip(filename: filename, reason: .alreadyMatchesPriorBatchPrefix))
                continue
            }

            if !includeBaseline && baselineLowercased.contains(filename.lowercased()) {
                skips.append(PlannedSkip(filename: filename, reason: .protectedBaselineFile))
                continue
            }

            let mediaKind = MediaKind.classify(filename: filename)
            if !rule.mediaFilter.matches(mediaKind) {
                skips.append(PlannedSkip(filename: filename, reason: .unsupportedMediaKind))
                continue
            }

            let originalExt = (filename as NSString).pathExtension
            let formattedExt = rule.lowercaseExtension ? originalExt.lowercased() : originalExt

            var candidateName: String
            repeat {
                currentCounter += 1
                let formattedNumber = formatSequence(currentCounter, zeroPadDigits: effectiveZeroPadDigits)
                let base = "\(activePrefix)\(effectiveSeparator)\(formattedNumber)"
                candidateName = formattedExt.isEmpty ? base : "\(base).\(formattedExt)"
            } while occupiedLowercased.contains(candidateName.lowercased())

            occupiedLowercased.insert(candidateName.lowercased())

            renames.append(
                PlannedRename(
                    ruleID: rule.id,
                    directoryPath: standardizedDir,
                    originalFilename: filename,
                    newFilename: candidateName,
                    appliedPrefix: activePrefix,
                    sequenceNumber: currentCounter
                )
            )
        }

        return DirectoryRenamePlan(
            directoryPath: standardizedDir,
            activePrefix: activePrefix,
            renames: renames,
            skips: skips
        )
    }

    public static func formatSequence(_ value: Int, zeroPadDigits: Int) -> String {
        if zeroPadDigits <= 1 {
            return String(value)
        }
        return String(format: "%0*d", zeroPadDigits, value)
    }
}
