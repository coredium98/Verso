import AppKit
import Foundation
import ServiceManagement
import VersoCore
import VersoMetadata
import VersoSystem

@MainActor
final class DaemonController {
    private let store: RuleStore
    private let watcher = DirectoryTreeWatcher(latencySeconds: 0.35)
    private var state: PersistedAppState
    private var activeSecurityScopedURLs: [UUID: URL] = [:]
    private var inFlightDirectories: Set<String> = []
    private var snapshotObservers: [UUID: (AppSnapshotDTO) -> Void] = [:]
    private var lastError: String?

    init(store: RuleStore = RuleStore()) {
        self.store = store
        self.state = store.load()
        restoreSecurityScopedBookmarks()
        refreshWatchers()
    }

    func shutdown() {
        watcher.stop()
        for url in activeSecurityScopedURLs.values {
            url.stopAccessingSecurityScopedResource()
        }
        activeSecurityScopedURLs.removeAll()
    }

    func dismissError() -> AppSnapshotDTO {
        lastError = nil
        broadcastSnapshot()
        return buildSnapshot()
    }

    var isGloballyPaused: Bool { state.isGloballyPaused }
    var showMenuBarExtra: Bool { state.showMenuBarExtra }
    var uiLanguage: String { state.uiLanguage }
    var rules: [FolderRule] { state.rules }

    @discardableResult
    func addObserver(_ handler: @escaping (AppSnapshotDTO) -> Void) -> UUID {
        let token = UUID()
        snapshotObservers[token] = handler
        return token
    }

    func removeObserver(_ token: UUID) {
        snapshotObservers.removeValue(forKey: token)
    }

    func buildSnapshot() -> AppSnapshotDTO {
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]

        let ruleDTOs = state.rules.map { buildRuleDTO($0) }
        let activityDTOs = state.recentActivity.prefix(120).map { rec in
            RenameRecordDTO(
                id: rec.id.uuidString,
                ruleID: rec.ruleID.uuidString,
                directoryPath: rec.directoryPath,
                originalFilename: rec.originalFilename,
                newFilename: rec.newFilename,
                appliedPrefix: rec.appliedPrefix,
                sequenceNumber: rec.sequenceNumber,
                timestamp: iso.string(from: rec.timestamp),
                destinationPath: rec.destinationPath
            )
        }

        let version = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0.1.0"

        return AppSnapshotDTO(
            version: version,
            isGloballyPaused: state.isGloballyPaused,
            launchAtLoginEnabled: SMAppService.mainApp.status == .enabled,
            showMenuBarExtra: state.showMenuBarExtra,
            uiLanguage: state.uiLanguage == "en" ? "en" : "fr",
            lastError: lastError,
            rules: ruleDTOs,
            recentActivity: Array(activityDTOs)
        )
    }

    func pickAndAddFolder(defaultMode: RuleTargetMode = .subfolders) -> AppSnapshotDTO {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = true
        panel.prompt = state.uiLanguage == "en" ? "Watch Folder" : "Surveiller"

        NSApp.activate(ignoringOtherApps: true)
        guard panel.runModal() == .OK, !panel.urls.isEmpty else {
            return buildSnapshot()
        }

        _ = addFolderURLs(panel.urls, defaultMode: defaultMode)
        return buildSnapshot()
    }

    /// Registers one or multiple directories (via NSOpenPanel or Finder Drag-and-Drop). Returns the last added rule ID if any.
    @discardableResult
    func addFolderURLs(_ urls: [URL], defaultMode: RuleTargetMode = .subfolders) -> UUID? {
        var lastAddedID: UUID?
        var isDir: ObjCBool = false

        for rawURL in urls {
            let selectedURL = rawURL.standardizedFileURL
            guard FileManager.default.fileExists(atPath: selectedURL.path, isDirectory: &isDir),
                  isDir.boolValue else {
                continue
            }

            let standardizedPath = selectedURL.path
            if FilenameSanitizer.isRestrictedRootPath(standardizedPath) {
                lastError = state.uiLanguage == "en"
                    ? "System or home root folder cannot be watched directly: \(standardizedPath)"
                    : "Ce dossier système ou racine ne peut pas être surveillé directement : \(standardizedPath)"
                broadcastSnapshot()
                continue
            }
            if let existing = state.rules.first(where: { $0.folderPath.caseInsensitiveCompare(standardizedPath) == .orderedSame }) {
                lastAddedID = existing.id
                continue
            }

            let bookmark = try? selectedURL.bookmarkData(
                options: [.withSecurityScope],
                includingResourceValuesForKeys: nil,
                relativeTo: nil
            )

            let rootBaseline = Set(FileSystemRenamer.listDirectRegularFilenames(in: standardizedPath))
            var initialOverrides: [String: SubfolderOverride] = [:]
            for rel in FileSystemRenamer.discoverSubfolders(in: standardizedPath, includeNested: true) {
                let subPath = URL(fileURLWithPath: standardizedPath).appendingPathComponent(rel).path
                let files = Set(FileSystemRenamer.listDirectRegularFilenames(in: subPath))
                if !files.isEmpty {
                    initialOverrides[rel] = SubfolderOverride(
                        relativePath: rel,
                        baselineFilenames: files
                    )
                }
            }

            let newRule = FolderRule(
                folderPath: standardizedPath,
                isEnabled: true,
                targetMode: defaultMode,
                bookmarkData: bookmark,
                knownPrefixes: [selectedURL.lastPathComponent],
                baselineFilenames: rootBaseline,
                subfolderOverrides: initialOverrides
            )

            if selectedURL.startAccessingSecurityScopedResource() {
                activeSecurityScopedURLs[newRule.id] = selectedURL
            }

            state.rules.append(newRule)
            lastAddedID = newRule.id
        }

        if lastAddedID != nil {
            persistAndBroadcast(refreshFSEvents: true)
        }
        return lastAddedID
    }

    func reauthorizeRuleFolder(ruleID: String) -> AppSnapshotDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let idx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return buildSnapshot()
        }

        let ruleURL = URL(fileURLWithPath: state.rules[idx].folderPath, isDirectory: true)
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.allowsMultipleSelection = false
        panel.directoryURL = ruleURL
        panel.prompt = state.uiLanguage == "en" ? "Grant Access" : "Autoriser l'accès"

        NSApp.activate(ignoringOtherApps: true)
        guard panel.runModal() == .OK, let grantedURL = panel.url else {
            return buildSnapshot()
        }

        if let bookmark = try? grantedURL.bookmarkData(
            options: [.withSecurityScope],
            includingResourceValuesForKeys: nil,
            relativeTo: nil
        ) {
            state.rules[idx].bookmarkData = bookmark
        }
        if grantedURL.startAccessingSecurityScopedResource() {
            activeSecurityScopedURLs[uuid] = grantedURL
        }
        lastError = nil
        persistAndBroadcast(refreshFSEvents: true)
        return buildSnapshot()
    }

    func openFullDiskAccessSettings() {
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles") {
            NSWorkspace.shared.open(url)
        }
    }

    func updateRule(_ payload: UpdateRulePayloadDTO) -> AppSnapshotDTO {
        guard let uuid = UUID(uuidString: payload.ruleID),
              let idx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return buildSnapshot()
        }

        var rule = state.rules[idx]
        let previousEffectivePrefix = rule.effectiveDirectPrefix
        let wasEnabled = rule.isEnabled

        if let isEnabled = payload.isEnabled {
            rule.isEnabled = isEnabled
        }
        if let targetMode = payload.targetMode {
            rule.targetMode = targetMode
        }
        if let customPrefix = payload.customPrefix {
            rule.customPrefix = FilenameSanitizer.sanitizePrefix(customPrefix)
            let nextEffective = rule.effectiveDirectPrefix
            rule.knownPrefixes.insert(previousEffectivePrefix)
            rule.knownPrefixes.insert(nextEffective)
            if previousEffectivePrefix.caseInsensitiveCompare(nextEffective) != .orderedSame {
                let currentFiles = FileSystemRenamer.listDirectRegularFilenames(in: rule.folderPath)
                rule.baselineFilenames.formUnion(currentFiles)
            }
        }
        if let separator = payload.separator, !separator.isEmpty {
            rule.separator = FilenameSanitizer.sanitizeSeparator(separator)
        }
        if let zeroPadDigits = payload.zeroPadDigits {
            rule.zeroPadDigits = max(1, min(6, zeroPadDigits))
        }
        if let counterScope = payload.counterScope {
            rule.counterScope = counterScope
        }
        if let mediaFilter = payload.mediaFilter {
            rule.mediaFilter = mediaFilter
        }
        if let lowercaseExtension = payload.lowercaseExtension {
            rule.lowercaseExtension = lowercaseExtension
        }
        if let includeNestedSubfolders = payload.includeNestedSubfolders {
            rule.includeNestedSubfolders = includeNestedSubfolders
        }

        state.rules[idx] = rule
        persistAndBroadcast(refreshFSEvents: wasEnabled != rule.isEnabled)
        return buildSnapshot()
    }

    func removeRule(ruleID: String) -> AppSnapshotDTO {
        guard let uuid = UUID(uuidString: ruleID) else {
            return buildSnapshot()
        }
        if let scopedURL = activeSecurityScopedURLs.removeValue(forKey: uuid) {
            scopedURL.stopAccessingSecurityScopedResource()
        }
        state.rules.removeAll { $0.id == uuid }
        persistAndBroadcast(refreshFSEvents: true)
        return buildSnapshot()
    }

    func setSubfolderOverride(_ payload: SetSubfolderOverridePayloadDTO) -> AppSnapshotDTO {
        guard let uuid = UUID(uuidString: payload.ruleID),
              let idx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return buildSnapshot()
        }

        var rule = state.rules[idx]
        let subDirURL = URL(fileURLWithPath: rule.folderPath).appendingPathComponent(payload.relativePath)
        let folderName = subDirURL.lastPathComponent

        var existing = rule.subfolderOverrides[payload.relativePath] ?? SubfolderOverride(relativePath: payload.relativePath)
        let previousTrimmed = FilenameSanitizer.sanitizePrefix(existing.customPrefix)
        let previousEffective = previousTrimmed.isEmpty ? folderName : previousTrimmed

        let nextTrimmed = FilenameSanitizer.sanitizePrefix(payload.customPrefix)
        let nextEffective = nextTrimmed.isEmpty ? folderName : nextTrimmed

        existing.customPrefix = nextTrimmed
        existing.isPaused = payload.isPaused
        existing.counterScopeOverride = payload.counterScopeOverride
        existing.knownPrefixes.insert(folderName)
        existing.knownPrefixes.insert(previousEffective)
        existing.knownPrefixes.insert(nextEffective)

        if previousEffective.caseInsensitiveCompare(nextEffective) != .orderedSame {
            let currentFiles = FileSystemRenamer.listDirectRegularFilenames(in: subDirURL.path)
            existing.baselineFilenames.formUnion(currentFiles)
        }

        rule.subfolderOverrides[payload.relativePath] = existing
        state.rules[idx] = rule
        persistAndBroadcast(refreshFSEvents: false)
        return buildSnapshot()
    }

    func removeSubfolderOverride(ruleID: String, relativePath: String) -> AppSnapshotDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let idx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return buildSnapshot()
        }

        var rule = state.rules[idx]
        if let current = rule.subfolderOverrides[relativePath] {
            let subDirURL = URL(fileURLWithPath: rule.folderPath).appendingPathComponent(relativePath)
            var cleaned = current
            cleaned.customPrefix = ""
            cleaned.isPaused = false
            cleaned.counterScopeOverride = nil
            cleaned.baselineFilenames.formUnion(FileSystemRenamer.listDirectRegularFilenames(in: subDirURL.path))
            rule.subfolderOverrides[relativePath] = cleaned
        }
        state.rules[idx] = rule
        persistAndBroadcast(refreshFSEvents: false)
        return buildSnapshot()
    }

    func scanRuleNow(ruleID: String) async -> AppSnapshotDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let rule = state.rules.first(where: { $0.id == uuid }) else {
            return buildSnapshot()
        }

        var dirs: Set<String> = []
        switch rule.targetMode {
        case .directFolder:
            dirs.insert(rule.folderPath)
        case .subfolders:
            for rel in FileSystemRenamer.discoverSubfolders(in: rule.folderPath, includeNested: rule.includeNestedSubfolders) {
                let full = URL(fileURLWithPath: rule.folderPath).appendingPathComponent(rel).standardizedFileURL.path
                dirs.insert(full)
            }
        }

        await processChangedDirectories(dirs, bypassGlobalPause: true)
        return buildSnapshot()
    }

    func previewWhitespaceCleanup(ruleID: String, relativeSubfolderPath: String?) -> WhitespaceCleanupPreviewDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let rule = state.rules.first(where: { $0.id == uuid }) else {
            return WhitespaceCleanupPreviewDTO(totalFiles: 0, affectedDirectories: 0, samples: [])
        }

        let plans = collectWhitespaceCleanupPlans(for: rule, relativeSubfolderPath: relativeSubfolderPath)
        let uniqueDirs = Set(plans.map(\.directoryPath))
        let samples = plans.prefix(6).map {
            WhitespaceCleanupSampleDTO(
                originalFilename: $0.originalFilename,
                cleanedFilename: $0.cleanedFilename
            )
        }
        return WhitespaceCleanupPreviewDTO(
            totalFiles: plans.count,
            affectedDirectories: uniqueDirs.count,
            samples: Array(samples)
        )
    }

    func executeWhitespaceCleanup(ruleID: String, relativeSubfolderPath: String?) -> AppSnapshotDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let ruleIdx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return buildSnapshot()
        }

        var rule = state.rules[ruleIdx]
        let plans = collectWhitespaceCleanupPlans(for: rule, relativeSubfolderPath: relativeSubfolderPath)
        guard !plans.isEmpty else {
            return buildSnapshot()
        }

        let fm = FileManager.default
        let now = Date()
        var completed: [RenameRecord] = []

        for item in plans {
            let dirURL = URL(fileURLWithPath: item.directoryPath, isDirectory: true)
            let srcURL = dirURL.appendingPathComponent(item.originalFilename)
            let dstURL = dirURL.appendingPathComponent(item.cleanedFilename)

            guard fm.fileExists(atPath: srcURL.path), !fm.fileExists(atPath: dstURL.path) else {
                continue
            }

            do {
                try fm.moveItem(at: srcURL, to: dstURL)

                // Keep baseline protection synchronized so cleaned legacy files are never retroactively re-numbered.
                if let rel = SequencePlanner.relativeSubpath(rootPath: rule.folderPath, targetDirectoryPath: item.directoryPath) {
                    if rel.isEmpty {
                        if rule.baselineFilenames.remove(item.originalFilename) != nil {
                            rule.baselineFilenames.insert(item.cleanedFilename)
                        }
                    } else if var override = rule.subfolderOverrides[rel] {
                        if override.baselineFilenames.remove(item.originalFilename) != nil {
                            override.baselineFilenames.insert(item.cleanedFilename)
                        }
                        rule.subfolderOverrides[rel] = override
                    }
                }

                completed.append(
                    RenameRecord(
                        ruleID: rule.id,
                        directoryPath: item.directoryPath,
                        originalFilename: item.originalFilename,
                        newFilename: item.cleanedFilename,
                        appliedPrefix: "trim",
                        sequenceNumber: 0,
                        timestamp: now
                    )
                )
            } catch {
                lastError = state.uiLanguage == "en"
                    ? "Could not trim spaces for \(item.originalFilename): \(error.localizedDescription)"
                    : "Impossible de nettoyer \(item.originalFilename) : \(error.localizedDescription)"
            }
        }

        state.rules[ruleIdx] = rule
        if !completed.isEmpty {
            state.recentActivity.insert(contentsOf: completed.reversed(), at: 0)
            if state.recentActivity.count > 200 {
                state.recentActivity = Array(state.recentActivity.prefix(200))
            }
            persistAndBroadcast(refreshFSEvents: false)
        } else {
            broadcastSnapshot()
        }
        return buildSnapshot()
    }

    private func collectWhitespaceCleanupPlans(
        for rule: FolderRule,
        relativeSubfolderPath: String?
    ) -> [PlannedWhitespaceCleanup] {
        var targetDirectories: [String] = []

        if let rel = relativeSubfolderPath, !rel.isEmpty {
            let full = URL(fileURLWithPath: rule.folderPath).appendingPathComponent(rel).standardizedFileURL.path
            targetDirectories.append(full)
        } else {
            targetDirectories.append(rule.folderPath)
            let discovered = FileSystemRenamer.discoverSubfolders(
                in: rule.folderPath,
                includeNested: rule.includeNestedSubfolders
            )
            for rel in discovered {
                let full = URL(fileURLWithPath: rule.folderPath).appendingPathComponent(rel).standardizedFileURL.path
                targetDirectories.append(full)
            }
        }

        var allPlans: [PlannedWhitespaceCleanup] = []
        for dirPath in targetDirectories {
            let files = FileSystemRenamer.listDirectRegularFilenames(in: dirPath)
            let dirPlans = WhitespaceCleaner.planDirectoryCleanup(directoryPath: dirPath, filenames: files)
            allPlans.append(contentsOf: dirPlans)
        }
        return allPlans
    }

    func setGlobalPause(_ paused: Bool) -> AppSnapshotDTO {
        state.isGloballyPaused = paused
        persistAndBroadcast(refreshFSEvents: true)
        return buildSnapshot()
    }

    func setShowMenuBarExtra(_ visible: Bool) -> AppSnapshotDTO {
        state.showMenuBarExtra = visible
        if !visible {
            // Ensure app remains accessible in the Dock whenever menu bar extra is hidden.
            NSApp.setActivationPolicy(.regular)
        }
        persistAndBroadcast(refreshFSEvents: false)
        return buildSnapshot()
    }

    func setLanguage(_ language: String) -> AppSnapshotDTO {
        state.uiLanguage = language == "en" ? "en" : "fr"
        persistAndBroadcast(refreshFSEvents: false)
        return buildSnapshot()
    }

    func setLaunchAtLogin(_ enabled: Bool) -> AppSnapshotDTO {
        do {
            if enabled {
                try SMAppService.mainApp.register()
            } else {
                try SMAppService.mainApp.unregister()
            }
        } catch {
            lastError = state.uiLanguage == "en"
                ? "Could not update Launch at Login: \(error.localizedDescription)"
                : "Impossible de modifier le lancement au démarrage : \(error.localizedDescription)"
        }
        broadcastSnapshot()
        return buildSnapshot()
    }

    func clearActivity() -> AppSnapshotDTO {
        state.recentActivity.removeAll()
        persistAndBroadcast(refreshFSEvents: false)
        return buildSnapshot()
    }

    func inspectMedia(filePath: String) -> MediaMetadataSummary? {
        MediaMetadataInspector.inspect(filePath: filePath)
    }

    func revealInFinder(path: String) {
        let url = URL(fileURLWithPath: path)
        var isDir: ObjCBool = false
        if FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir) {
            if isDir.boolValue {
                NSWorkspace.shared.open(url)
            } else {
                NSWorkspace.shared.activateFileViewerSelecting([url])
            }
        }
    }

    // MARK: - FSEvents coordination

    private func restoreSecurityScopedBookmarks() {
        for idx in state.rules.indices {
            guard let data = state.rules[idx].bookmarkData else { continue }
            var isStale = false
            if let resolved = try? URL(
                resolvingBookmarkData: data,
                options: [.withSecurityScope],
                relativeTo: nil,
                bookmarkDataIsStale: &isStale
            ) {
                if resolved.startAccessingSecurityScopedResource() {
                    activeSecurityScopedURLs[state.rules[idx].id] = resolved
                }
                if isStale,
                   let refreshed = try? resolved.bookmarkData(
                       options: [.withSecurityScope],
                       includingResourceValuesForKeys: nil,
                       relativeTo: nil
                   ) {
                    state.rules[idx].bookmarkData = refreshed
                }
            }
        }
    }

    private func refreshWatchers() {
        if state.isGloballyPaused {
            watcher.stop()
            return
        }

        let activeRoots = state.rules
            .filter(\.isEnabled)
            .map(\.folderPath)

        watcher.updateWatchedRoots(activeRoots) { [weak self] changedDirectories in
            Task { @MainActor [weak self] in
                await self?.processChangedDirectories(changedDirectories, bypassGlobalPause: false)
            }
        }
    }

    private func processChangedDirectories(_ directories: Set<String>, bypassGlobalPause: Bool) async {
        if state.isGloballyPaused && !bypassGlobalPause {
            return
        }

        var didMutate = false
        var retryDirectories = Set<String>()

        for dirPath in directories.sorted() {
            if inFlightDirectories.contains(dirPath) {
                continue
            }

            guard let matchingRule = bestMatchingRule(forDirectory: dirPath),
                  matchingRule.isEnabled else {
                continue
            }

            inFlightDirectories.insert(dirPath)
            defer { inFlightDirectories.remove(dirPath) }

            let allFiles = FileSystemRenamer.listDirectRegularFilenames(in: dirPath)
            let preliminaryPlan = SequencePlanner.planDirectory(
                rule: matchingRule,
                directoryPath: dirPath,
                existingFilenames: allFiles
            )

            guard !preliminaryPlan.renames.isEmpty else {
                continue
            }

            let candidateOriginalNames = preliminaryPlan.renames.map(\.originalFilename)
            let (stableSet, pendingSet) = await FileWriteStabilizer.partitionStableFiles(
                directoryPath: dirPath,
                candidateFilenames: candidateOriginalNames,
                windowMilliseconds: 220
            )

            if !pendingSet.isEmpty {
                retryDirectories.insert(dirPath)
            }

            guard !stableSet.isEmpty else {
                continue
            }

            let latestFiles = FileSystemRenamer.listDirectRegularFilenames(in: dirPath)
            let filteredForPlanning = latestFiles.filter { !pendingSet.contains($0) }
            let finalPlan = SequencePlanner.planDirectory(
                rule: matchingRule,
                directoryPath: dirPath,
                existingFilenames: filteredForPlanning
            )
            let readyRenames = finalPlan.renames.filter { stableSet.contains($0.originalFilename) }

            guard !readyRenames.isEmpty else {
                continue
            }

            let execResult = FileSystemRenamer.execute(readyRenames)
            if let firstFailure = execResult.failures.first {
                lastError = state.uiLanguage == "en"
                    ? "Rename failed for \(firstFailure.planned.originalFilename): \(firstFailure.detail)"
                    : "Échec du renommage de \(firstFailure.planned.originalFilename) : \(firstFailure.detail)"
            }
            if !execResult.completed.isEmpty {
                state.recentActivity.insert(contentsOf: execResult.completed.reversed(), at: 0)
                if state.recentActivity.count > 200 {
                    state.recentActivity = Array(state.recentActivity.prefix(200))
                }
                didMutate = true
            }
        }

        if didMutate {
            persistAndBroadcast(refreshFSEvents: false)
        } else {
            broadcastSnapshot()
        }

        if !retryDirectories.isEmpty {
            let dirsToRetry = retryDirectories
            Task { @MainActor [weak self] in
                try? await Task.sleep(nanoseconds: 750_000_000)
                await self?.processChangedDirectories(dirsToRetry, bypassGlobalPause: bypassGlobalPause)
            }
        }
    }

    private func bestMatchingRule(forDirectory dirPath: String) -> FolderRule? {
        state.rules
            .filter { SequencePlanner.relativeSubpath(rootPath: $0.folderPath, targetDirectoryPath: dirPath) != nil }
            .max { $0.folderPath.count < $1.folderPath.count }
    }

    private func persistAndBroadcast(refreshFSEvents: Bool) {
        do {
            try store.save(state)
        } catch {
            lastError = state.uiLanguage == "en"
                ? "Failed to save Verso settings: \(error.localizedDescription)"
                : "Impossible d'enregistrer les réglages Verso : \(error.localizedDescription)"
        }
        if refreshFSEvents {
            refreshWatchers()
        }
        broadcastSnapshot()
    }

    private func broadcastSnapshot() {
        guard !snapshotObservers.isEmpty else { return }
        let snap = buildSnapshot()
        for observer in snapshotObservers.values {
            observer(snap)
        }
    }

    private func buildRuleDTO(_ rule: FolderRule) -> FolderRuleDTO {
        let isReadable = FileSystemRenamer.isDirectoryReadable(rule.folderPath)
        let directFiles = isReadable ? FileSystemRenamer.listDirectRegularFilenames(in: rule.folderPath) : []
        let directDetected = PatternDetector.detect(
            filenames: directFiles,
            folderName: rule.folderName,
            mediaFilter: rule.mediaFilter
        )
        let directExplicit = FilenameSanitizer.sanitizePrefix(rule.customPrefix)
        let directAuto = directExplicit.isEmpty && directDetected != nil
        let directEffectivePrefix = !directExplicit.isEmpty
            ? directExplicit
            : (directDetected?.prefix ?? rule.effectiveDirectPrefix)
        let directSeparator = directDetected?.separator ?? rule.separator
        let directZeroPad = max(rule.zeroPadDigits, directDetected?.zeroPadDigits ?? 1)
        var directTracked = rule.knownPrefixes.union([rule.folderName, directEffectivePrefix])
        if let detected = directDetected {
            directTracked.formUnion(detected.allDetectedPrefixes)
        }

        let directPreview = computeNextStampPreview(
            activePrefix: directEffectivePrefix,
            separator: directSeparator,
            zeroPadDigits: directZeroPad,
            counterScope: rule.counterScope,
            knownPrefixes: directTracked,
            existingFilenames: directFiles
        )

        var subfolderDTOs: [DiscoveredSubfolderDTO] = []
        if rule.targetMode == .subfolders {
            let discovered = FileSystemRenamer.discoverSubfolders(
                in: rule.folderPath,
                includeNested: rule.includeNestedSubfolders
            )
            let allRelPaths = Array(Set(discovered).union(rule.subfolderOverrides.keys)).sorted {
                $0.localizedStandardCompare($1) == .orderedAscending
            }

            for rel in allRelPaths {
                let fullURL = URL(fileURLWithPath: rule.folderPath).appendingPathComponent(rel)
                guard FileManager.default.fileExists(atPath: fullURL.path) else { continue }

                let subName = fullURL.lastPathComponent
                let override = rule.subfolderOverrides[rel]
                let files = FileSystemRenamer.listDirectRegularFilenames(in: fullURL.path)
                let detected = PatternDetector.detect(
                    filenames: files,
                    folderName: subName,
                    mediaFilter: rule.mediaFilter
                )
                let custom = FilenameSanitizer.sanitizePrefix(override?.customPrefix ?? "")
                let isAuto = custom.isEmpty && detected != nil
                let effectivePrefix = !custom.isEmpty
                    ? custom
                    : (detected?.prefix ?? subName)
                let effectiveSeparator = detected?.separator ?? rule.separator
                let effectiveZeroPad = max(rule.zeroPadDigits, detected?.zeroPadDigits ?? 1)
                let effectiveScope = override?.counterScopeOverride ?? rule.counterScope
                let mediaCount = files.filter {
                    !MediaKind.isHiddenOrTemporary(filename: $0) && rule.mediaFilter.matches(MediaKind.classify(filename: $0))
                }.count
                var tracked = (override?.knownPrefixes ?? []).union([subName, effectivePrefix])
                if let detected {
                    tracked.formUnion(detected.allDetectedPrefixes)
                }

                let nextPreview = computeNextStampPreview(
                    activePrefix: effectivePrefix,
                    separator: effectiveSeparator,
                    zeroPadDigits: effectiveZeroPad,
                    counterScope: effectiveScope,
                    knownPrefixes: tracked,
                    existingFilenames: files
                )

                subfolderDTOs.append(
                    DiscoveredSubfolderDTO(
                        relativePath: rel,
                        folderName: subName,
                        effectivePrefix: effectivePrefix,
                        customPrefix: custom,
                        detectedPrefix: detected?.prefix,
                        isPatternAutoDetected: isAuto,
                        isPaused: override?.isPaused ?? false,
                        counterScopeOverride: override?.counterScopeOverride,
                        knownPrefixes: tracked.sorted(),
                        mediaFileCount: mediaCount,
                        nextSequencePreview: nextPreview
                    )
                )
            }
        }

        return FolderRuleDTO(
            id: rule.id.uuidString,
            folderPath: rule.folderPath,
            folderName: rule.folderName,
            isEnabled: rule.isEnabled,
            needsPermission: !isReadable,
            targetMode: rule.targetMode,
            customPrefix: rule.customPrefix,
            effectiveDirectPrefix: directEffectivePrefix,
            directDetectedPrefix: directDetected?.prefix,
            isDirectPatternAutoDetected: directAuto,
            separator: rule.separator,
            zeroPadDigits: rule.zeroPadDigits,
            counterScope: rule.counterScope,
            mediaFilter: rule.mediaFilter,
            lowercaseExtension: rule.lowercaseExtension,
            includeNestedSubfolders: rule.includeNestedSubfolders,
            knownPrefixes: rule.knownPrefixes.sorted(),
            directNextSequencePreview: directPreview,
            discoveredSubfolders: subfolderDTOs
        )
    }

    private func computeNextStampPreview(
        activePrefix: String,
        separator: String,
        zeroPadDigits: Int,
        counterScope: CounterScope,
        knownPrefixes: Set<String>,
        existingFilenames: [String]
    ) -> String {
        var maxSeq = 0
        for file in existingFilenames {
            switch counterScope {
            case .perPrefix:
                if let parsed = FilenameParser.parse(filename: file, prefix: activePrefix, separator: separator) {
                    maxSeq = max(maxSeq, parsed.sequenceNumber)
                }
            case .perFolder:
                if let parsed = FilenameParser.parseMatchingAny(filename: file, prefixes: knownPrefixes, separator: separator) {
                    maxSeq = max(maxSeq, parsed.sequenceNumber)
                }
            }
        }
        let nextFormatted = SequencePlanner.formatSequence(maxSeq + 1, zeroPadDigits: zeroPadDigits)
        return "\(activePrefix)\(separator)\(nextFormatted)"
    }
}
