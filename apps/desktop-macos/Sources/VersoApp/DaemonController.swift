import AppKit
import Contacts
import Foundation
import ServiceManagement
import UniformTypeIdentifiers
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
    private var suppressedMetadataDirectories: [String: Date] = [:]
    private var snapshotObservers: [UUID: (AppSnapshotDTO) -> Void] = [:]
    private var mediaBatchObservers: [UUID: (MediaMetadataBatchEventDTO) -> Void] = [:]
    private var aiIndexProgressObservers: [UUID: (AIIndexProgressEventDTO) -> Void] = [:]
    private var stateChangeObservers: [UUID: () -> Void] = [:]
    private var snapshotBroadcastTask: Task<Void, Never>?
    private var mediaStreamTask: Task<Void, Never>?
    private var startupAIIndexTask: Task<Void, Never>?
    private var aiIndexPaused: Bool = false
    private var aiIndexProgress = AIIndexProgressEventDTO(
        isIndexing: false,
        isPaused: false,
        processedCount: 0,
        totalCount: 0,
        currentFilename: nil
    )
    private var lastMetadataUndoBatch: [(filePath: String, previousPatch: MediaMetadataPatch)] = []
    private var lastError: String?

    init(store: RuleStore = RuleStore()) {
        self.store = store
        self.state = store.load()
        restoreSecurityScopedBookmarks()
        refreshWatchers()
        scheduleStartupAIIndexingPass()
    }

    func shutdown() {
        snapshotBroadcastTask?.cancel()
        snapshotBroadcastTask = nil
        mediaStreamTask?.cancel()
        mediaStreamTask = nil
        startupAIIndexTask?.cancel()
        startupAIIndexTask = nil
        watcher.stop()
        for url in activeSecurityScopedURLs.values {
            url.stopAccessingSecurityScopedResource()
        }
        activeSecurityScopedURLs.removeAll()
    }

    func dismissError() async -> AppSnapshotDTO {
        lastError = nil
        return await buildAndBroadcastSnapshot()
    }

    var isGloballyPaused: Bool { state.isGloballyPaused }
    var masterFilesLocked: Bool { state.masterFilesLocked }
    var showMenuBarExtra: Bool { state.showMenuBarExtra }
    var uiLanguage: String { state.uiLanguage }
    var rules: [FolderRule] { state.rules }
    var hasUndoableActivity: Bool { !state.recentActivity.isEmpty }

    @discardableResult
    func addObserver(_ handler: @escaping (AppSnapshotDTO) -> Void) -> UUID {
        let token = UUID()
        snapshotObservers[token] = handler
        return token
    }

    func removeObserver(_ token: UUID) {
        snapshotObservers.removeValue(forKey: token)
    }

    @discardableResult
    func addMediaBatchObserver(_ handler: @escaping (MediaMetadataBatchEventDTO) -> Void) -> UUID {
        let token = UUID()
        mediaBatchObservers[token] = handler
        return token
    }

    func removeMediaBatchObserver(_ token: UUID) {
        mediaBatchObservers.removeValue(forKey: token)
    }

    @discardableResult
    func addAIIndexProgressObserver(_ handler: @escaping (AIIndexProgressEventDTO) -> Void) -> UUID {
        let token = UUID()
        aiIndexProgressObservers[token] = handler
        return token
    }

    func removeAIIndexProgressObserver(_ token: UUID) {
        aiIndexProgressObservers.removeValue(forKey: token)
    }

    func getAIIndexProgress() -> AIIndexProgressEventDTO {
        aiIndexProgress
    }

    func setAIIndexPaused(_ paused: Bool) -> AIIndexProgressEventDTO {
        aiIndexPaused = paused
        if paused {
            startupAIIndexTask?.cancel()
            startupAIIndexTask = nil
            aiIndexProgress.isIndexing = false
            aiIndexProgress.isPaused = true
            aiIndexProgress.currentFilename = nil
            emitAIIndexProgress()
        } else {
            aiIndexProgress.isPaused = false
            emitAIIndexProgress()
            scheduleStartupAIIndexingPass()
        }
        return aiIndexProgress
    }

    private func emitAIIndexProgress() {
        let current = aiIndexProgress
        for observer in aiIndexProgressObservers.values {
            observer(current)
        }
    }

    private func updateAIIndexProgress(_ next: AIIndexProgressEventDTO) {
        aiIndexProgress = next
        emitAIIndexProgress()
    }

    @discardableResult
    func addStateChangeObserver(_ handler: @escaping () -> Void) -> UUID {
        let token = UUID()
        stateChangeObservers[token] = handler
        return token
    }

    func removeStateChangeObserver(_ token: UUID) {
        stateChangeObservers.removeValue(forKey: token)
    }

    /// Builds a full UI snapshot asynchronously off the main actor so CloudStorage / large subfolder trees never stall UI responsiveness.
    func buildSnapshot() async -> AppSnapshotDTO {
        let rulesSnapshot = state.rules
        let recentSnapshot = Array(state.recentActivity.prefix(120))
        let paused = state.isGloballyPaused
        let launchAtLogin = SMAppService.mainApp.status == .enabled
        let showMenuBar = state.showMenuBarExtra
        let language = state.uiLanguage == "en" ? "en" : "fr"
        let errorText = lastError
        let version = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0.1.0"

        let ruleDTOs = await Task.detached(priority: .userInitiated) {
            await Self.buildAllRuleDTOs(rulesSnapshot)
        }.value

        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]

        let activityDTOs = recentSnapshot.map { rec in
            RenameRecordDTO(
                id: rec.id.uuidString,
                ruleID: rec.ruleID.uuidString,
                directoryPath: rec.directoryPath,
                originalFilename: rec.originalFilename,
                newFilename: rec.newFilename,
                appliedPrefix: rec.appliedPrefix,
                sequenceNumber: rec.sequenceNumber,
                timestamp: iso.string(from: rec.timestamp),
                destinationPath: rec.destinationPath,
                batchID: rec.batchID?.uuidString
            )
        }

        return AppSnapshotDTO(
            version: version,
            isGloballyPaused: paused,
            launchAtLoginEnabled: launchAtLogin,
            showMenuBarExtra: showMenuBar,
            uiLanguage: language,
            lastError: errorText,
            rules: ruleDTOs,
            recentActivity: activityDTOs
        )
    }

    func pickAndAddFolder(defaultMode: RuleTargetMode = .subfolders) async -> AppSnapshotDTO {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = true
        panel.prompt = state.uiLanguage == "en" ? "Watch Folder" : "Surveiller"

        NSApp.activate(ignoringOtherApps: true)
        guard panel.runModal() == .OK, !panel.urls.isEmpty else {
            return await buildSnapshot()
        }

        _ = await addFolderURLs(panel.urls, defaultMode: defaultMode)
        return await buildSnapshot()
    }

    /// Registers one or multiple directories (via NSOpenPanel or Finder Drag-and-Drop). Returns the last added rule ID if any.
    @discardableResult
    func addFolderURLs(_ urls: [URL], defaultMode: RuleTargetMode = .subfolders) async -> UUID? {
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

            let startedScope = selectedURL.startAccessingSecurityScopedResource()
            let (rootBaseline, initialOverrides) = await Task.detached(priority: .userInitiated) {
                let rootFiles = Set(FileSystemRenamer.listDirectRegularFilenames(in: standardizedPath))
                var overrides: [String: SubfolderOverride] = [:]
                for rel in FileSystemRenamer.discoverSubfolders(in: standardizedPath, includeNested: true) {
                    let subPath = URL(fileURLWithPath: standardizedPath).appendingPathComponent(rel).path
                    let files = Set(FileSystemRenamer.listDirectRegularFilenames(in: subPath))
                    if !files.isEmpty {
                        overrides[rel] = SubfolderOverride(
                            relativePath: rel,
                            baselineFilenames: files
                        )
                    }
                }
                return (rootFiles, overrides)
            }.value

            let hasNestedSubfolders = initialOverrides.keys.contains { $0.contains("/") }
            let newRule = FolderRule(
                folderPath: standardizedPath,
                isEnabled: true,
                targetMode: defaultMode,
                includeNestedSubfolders: hasNestedSubfolders,
                bookmarkData: bookmark,
                knownPrefixes: [selectedURL.lastPathComponent],
                baselineFilenames: rootBaseline,
                subfolderOverrides: initialOverrides
            )

            if startedScope {
                activeSecurityScopedURLs[newRule.id] = selectedURL
            }

            state.rules.append(newRule)
            lastAddedID = newRule.id
        }

        if lastAddedID != nil {
            persistAndBroadcast(refreshFSEvents: true)
            scheduleStartupAIIndexingPass()
        }
        return lastAddedID
    }

    func reauthorizeRuleFolder(ruleID: String) async -> AppSnapshotDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let idx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return await buildSnapshot()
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
            return await buildSnapshot()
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
        return await persistAndReturnSnapshot(refreshFSEvents: true)
    }

    func openFullDiskAccessSettings() {
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles") {
            NSWorkspace.shared.open(url)
        }
    }

    func updateRule(_ payload: UpdateRulePayloadDTO) async -> AppSnapshotDTO {
        guard let uuid = UUID(uuidString: payload.ruleID),
              let idx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return await buildSnapshot()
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
                let folderPath = rule.folderPath
                let currentFiles = await Task.detached(priority: .userInitiated) {
                    FileSystemRenamer.listDirectRegularFilenames(in: folderPath)
                }.value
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
        if let autoNormalizeSubfolders = payload.autoNormalizeSubfolders {
            rule.autoNormalizeSubfolders = autoNormalizeSubfolders
        }

        state.rules[idx] = rule
        return await persistAndReturnSnapshot(refreshFSEvents: wasEnabled != rule.isEnabled)
    }

    func removeRule(ruleID: String) async -> AppSnapshotDTO {
        guard let uuid = UUID(uuidString: ruleID) else {
            return await buildSnapshot()
        }
        if let scopedURL = activeSecurityScopedURLs.removeValue(forKey: uuid) {
            scopedURL.stopAccessingSecurityScopedResource()
        }
        state.rules.removeAll { $0.id == uuid }
        return await persistAndReturnSnapshot(refreshFSEvents: true)
    }

    func setSubfolderOverride(_ payload: SetSubfolderOverridePayloadDTO) async -> AppSnapshotDTO {
        guard let uuid = UUID(uuidString: payload.ruleID),
              let idx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return await buildSnapshot()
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
            let subPath = subDirURL.path
            let currentFiles = await Task.detached(priority: .userInitiated) {
                FileSystemRenamer.listDirectRegularFilenames(in: subPath)
            }.value
            existing.baselineFilenames.formUnion(currentFiles)
        }

        rule.subfolderOverrides[payload.relativePath] = existing
        state.rules[idx] = rule
        return await persistAndReturnSnapshot(refreshFSEvents: false)
    }

    func removeSubfolderOverride(ruleID: String, relativePath: String) async -> AppSnapshotDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let idx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return await buildSnapshot()
        }

        var rule = state.rules[idx]
        if let current = rule.subfolderOverrides[relativePath] {
            let subPath = URL(fileURLWithPath: rule.folderPath).appendingPathComponent(relativePath).path
            let currentFiles = await Task.detached(priority: .userInitiated) {
                FileSystemRenamer.listDirectRegularFilenames(in: subPath)
            }.value
            var cleaned = current
            cleaned.customPrefix = ""
            cleaned.isPaused = false
            cleaned.counterScopeOverride = nil
            cleaned.baselineFilenames.formUnion(currentFiles)
            rule.subfolderOverrides[relativePath] = cleaned
        }
        state.rules[idx] = rule
        return await persistAndReturnSnapshot(refreshFSEvents: false)
    }

    private func masterLockErrorMessage() -> String {
        state.uiLanguage == "en"
            ? "Master files lock is enabled. Disable Read-Only Master Protection in Settings to modify original files."
            : "Le verrouillage des fichiers maîtres est actif. Désactivez la protection lecture seule dans Réglages pour modifier les originaux."
    }

    func getMasterFilesLocked() -> [String: Bool] {
        ["masterFilesLocked": state.masterFilesLocked]
    }

    func setMasterFilesLocked(_ locked: Bool) async -> [String: Bool] {
        state.masterFilesLocked = locked
        persistAndBroadcast(refreshFSEvents: false)
        return ["masterFilesLocked": state.masterFilesLocked]
    }

    func scanRuleNow(ruleID: String) async -> AppSnapshotDTO {
        if state.masterFilesLocked {
            lastError = masterLockErrorMessage()
            return await buildAndBroadcastSnapshot()
        }
        guard let uuid = UUID(uuidString: ruleID),
              let rule = state.rules.first(where: { $0.id == uuid }) else {
            return await buildSnapshot()
        }

        let dirs = await Task.detached(priority: .userInitiated) { () -> Set<String> in
            var result: Set<String> = []
            switch rule.targetMode {
            case .directFolder:
                result.insert(rule.folderPath)
            case .subfolders:
                result.insert(rule.folderPath)
                for rel in FileSystemRenamer.discoverSubfolders(in: rule.folderPath, includeNested: rule.includeNestedSubfolders) {
                    let full = URL(fileURLWithPath: rule.folderPath).appendingPathComponent(rel).standardizedFileURL.path
                    result.insert(full)
                }
            }
            return result
        }.value

        await processChangedDirectories(dirs, bypassGlobalPause: true)
        return await buildSnapshot()
    }

    func previewWhitespaceCleanup(
        ruleID: String,
        relativeSubfolderPath: String?,
        allowedKindNames: [String]? = nil
    ) async -> WhitespaceCleanupPreviewDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let rule = state.rules.first(where: { $0.id == uuid }) else {
            return WhitespaceCleanupPreviewDTO(totalFiles: 0, affectedDirectories: 0, categories: [], samples: [])
        }

        let allowedKinds = Self.parseWhitespaceKinds(allowedKindNames)
        let plans = await Task.detached(priority: .userInitiated) {
            Self.collectWhitespaceCleanupPlans(
                for: rule,
                relativeSubfolderPath: relativeSubfolderPath,
                allowedKinds: allowedKinds
            )
        }.value

        let uniqueDirs = Set(plans.map(\.directoryPath))
        let orderedKinds: [WhitespaceIssueKind] = [.leading, .trailing, .doubleSpaces]
        var categories: [WhitespaceCategorySummaryDTO] = []

        for kind in orderedKinds {
            let matching = plans.filter { $0.kinds.contains(kind) }
            guard !matching.isEmpty else { continue }
            // Pick the clearest example for this category: prefer single-issue files, then shortest filename.
            let best = matching.min { lhs, rhs in
                let lhsPure = lhs.kinds.count == 1
                let rhsPure = rhs.kinds.count == 1
                if lhsPure != rhsPure {
                    return lhsPure && !rhsPure
                }
                if lhs.originalFilename.count != rhs.originalFilename.count {
                    return lhs.originalFilename.count < rhs.originalFilename.count
                }
                return lhs.originalFilename.localizedStandardCompare(rhs.originalFilename) == .orderedAscending
            } ?? matching[0]

            let singleKindClean = WhitespaceCleaner.analyze(best.originalFilename, allowedKinds: [kind]).cleanedFilename
            categories.append(
                WhitespaceCategorySummaryDTO(
                    kind: kind.rawValue,
                    fileCount: matching.count,
                    sample: WhitespaceCleanupSampleDTO(
                        originalFilename: best.originalFilename,
                        cleanedFilename: singleKindClean
                    )
                )
            )
        }

        let samples = plans.prefix(6).map {
            WhitespaceCleanupSampleDTO(
                originalFilename: $0.originalFilename,
                cleanedFilename: $0.cleanedFilename
            )
        }
        return WhitespaceCleanupPreviewDTO(
            totalFiles: plans.count,
            affectedDirectories: uniqueDirs.count,
            categories: categories,
            samples: Array(samples)
        )
    }

    func executeWhitespaceCleanup(
        ruleID: String,
        relativeSubfolderPath: String?,
        allowedKindNames: [String]? = nil
    ) async -> AppSnapshotDTO {
        if state.masterFilesLocked {
            lastError = masterLockErrorMessage()
            return await buildAndBroadcastSnapshot()
        }
        guard let uuid = UUID(uuidString: ruleID),
              let ruleIdx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return await buildSnapshot()
        }

        let ruleSnapshot = state.rules[ruleIdx]
        let isEN = state.uiLanguage == "en"
        let allowedKinds = Self.parseWhitespaceKinds(allowedKindNames)

        let (completed, firstError) = await Task.detached(priority: .userInitiated) { () -> ([RenameRecord], String?) in
            let plans = Self.collectWhitespaceCleanupPlans(
                for: ruleSnapshot,
                relativeSubfolderPath: relativeSubfolderPath,
                allowedKinds: allowedKinds
            )
            guard !plans.isEmpty else { return ([], nil) }

            let fm = FileManager.default
            let now = Date()
            let batchID = UUID()
            var done: [RenameRecord] = []
            var errMsg: String?

            for item in plans {
                let dirURL = URL(fileURLWithPath: item.directoryPath, isDirectory: true)
                let srcURL = dirURL.appendingPathComponent(item.originalFilename)
                let dstURL = dirURL.appendingPathComponent(item.cleanedFilename)

                guard fm.fileExists(atPath: srcURL.path), !fm.fileExists(atPath: dstURL.path) else {
                    continue
                }

                do {
                    try fm.moveItem(at: srcURL, to: dstURL)
                    done.append(
                        RenameRecord(
                            ruleID: ruleSnapshot.id,
                            directoryPath: item.directoryPath,
                            originalFilename: item.originalFilename,
                            newFilename: item.cleanedFilename,
                            appliedPrefix: "trim",
                            sequenceNumber: 0,
                            timestamp: now,
                            batchID: batchID
                        )
                    )
                } catch {
                    if errMsg == nil {
                        errMsg = isEN
                            ? "Could not trim spaces for \(item.originalFilename): \(error.localizedDescription)"
                            : "Impossible de nettoyer \(item.originalFilename) : \(error.localizedDescription)"
                    }
                }
            }
            return (done, errMsg)
        }.value

        if let firstError {
            lastError = firstError
        }

        if let currentIdx = state.rules.firstIndex(where: { $0.id == uuid }), !completed.isEmpty {
            var updatedRule = state.rules[currentIdx]
            for rec in completed {
                if let rel = SequencePlanner.relativeSubpath(rootPath: updatedRule.folderPath, targetDirectoryPath: rec.directoryPath) {
                    if rel.isEmpty {
                        if updatedRule.baselineFilenames.remove(rec.originalFilename) != nil {
                            updatedRule.baselineFilenames.insert(rec.newFilename)
                        }
                    } else if var override = updatedRule.subfolderOverrides[rel] {
                        if override.baselineFilenames.remove(rec.originalFilename) != nil {
                            override.baselineFilenames.insert(rec.newFilename)
                        }
                        updatedRule.subfolderOverrides[rel] = override
                    }
                }
            }
            state.rules[currentIdx] = updatedRule
            state.recentActivity.insert(contentsOf: completed.reversed(), at: 0)
            if state.recentActivity.count > 200 {
                state.recentActivity = Array(state.recentActivity.prefix(200))
            }
            persistAndBroadcast(refreshFSEvents: false)
        } else {
            broadcastSnapshot()
        }
        return await buildSnapshot()
    }

    func previewSeriesAction(_ payload: SeriesActionPayloadDTO) async -> SeriesActionPreviewDTO {
        guard let uuid = UUID(uuidString: payload.ruleID),
              let rule = state.rules.first(where: { $0.id == uuid }) else {
            return SeriesActionPreviewDTO(totalFiles: 0, samples: [])
        }

        let plans = await Task.detached(priority: .userInitiated) {
            Self.planSeriesAction(rule: rule, payload: payload)
        }.value

        let samples = plans.prefix(6).map {
            SeriesRenameSampleDTO(
                originalFilename: $0.originalFilename,
                newFilename: $0.newFilename
            )
        }
        return SeriesActionPreviewDTO(totalFiles: plans.count, samples: Array(samples))
    }

    func executeSeriesAction(_ payload: SeriesActionPayloadDTO) async -> AppSnapshotDTO {
        if state.masterFilesLocked {
            lastError = masterLockErrorMessage()
            return await buildAndBroadcastSnapshot()
        }
        guard let uuid = UUID(uuidString: payload.ruleID),
              let ruleIdx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return await buildSnapshot()
        }

        let ruleSnapshot = state.rules[ruleIdx]
        let isEN = state.uiLanguage == "en"

        let (completed, firstError) = await Task.detached(priority: .userInitiated) { () -> ([RenameRecord], String?) in
            let plans = Self.planSeriesAction(rule: ruleSnapshot, payload: payload)
            guard !plans.isEmpty else { return ([], nil) }

            let fm = FileManager.default
            let now = Date()
            let batchID = UUID()
            var done: [RenameRecord] = []
            var errMsg: String?

            for item in plans {
                let dirURL = URL(fileURLWithPath: item.directoryPath, isDirectory: true)
                let srcURL = dirURL.appendingPathComponent(item.originalFilename)
                let dstURL = dirURL.appendingPathComponent(item.newFilename)

                guard fm.fileExists(atPath: srcURL.path) else { continue }
                let caseOnly = item.originalFilename.caseInsensitiveCompare(item.newFilename) == .orderedSame
                if !caseOnly && fm.fileExists(atPath: dstURL.path) { continue }

                do {
                    if caseOnly {
                        let tmpURL = dirURL.appendingPathComponent(".verso-series-\(UUID().uuidString)")
                        try fm.moveItem(at: srcURL, to: tmpURL)
                        try fm.moveItem(at: tmpURL, to: dstURL)
                    } else {
                        try fm.moveItem(at: srcURL, to: dstURL)
                    }
                    done.append(
                        RenameRecord(
                            ruleID: ruleSnapshot.id,
                            directoryPath: item.directoryPath,
                            originalFilename: item.originalFilename,
                            newFilename: item.newFilename,
                            appliedPrefix: item.appliedPrefix,
                            sequenceNumber: item.sequenceNumber,
                            timestamp: now,
                            batchID: batchID
                        )
                    )
                } catch {
                    if errMsg == nil {
                        errMsg = isEN
                            ? "Could not rename \(item.originalFilename): \(error.localizedDescription)"
                            : "Impossible de renommer \(item.originalFilename) : \(error.localizedDescription)"
                    }
                }
            }
            return (done, errMsg)
        }.value

        if let firstError {
            lastError = firstError
        }

        if let currentIdx = state.rules.firstIndex(where: { $0.id == uuid }), !completed.isEmpty {
            var updatedRule = state.rules[currentIdx]
            let cleanTarget = FilenameSanitizer.sanitizePrefix(payload.targetPrefix)
            let rel = payload.relativeSubfolderPath

            if !rel.isEmpty {
                let subName = URL(fileURLWithPath: updatedRule.folderPath).appendingPathComponent(rel).lastPathComponent
                var override = updatedRule.subfolderOverrides[rel] ?? SubfolderOverride(relativePath: rel)
                for rec in completed {
                    if override.baselineFilenames.remove(rec.originalFilename) != nil {
                        override.baselineFilenames.insert(rec.newFilename)
                    }
                }
                if !cleanTarget.isEmpty {
                    override.customPrefix = cleanTarget == subName ? "" : cleanTarget
                    override.knownPrefixes.insert(cleanTarget)
                }
                updatedRule.subfolderOverrides[rel] = override
            } else {
                for rec in completed {
                    if updatedRule.baselineFilenames.remove(rec.originalFilename) != nil {
                        updatedRule.baselineFilenames.insert(rec.newFilename)
                    }
                }
                if !cleanTarget.isEmpty {
                    updatedRule.customPrefix = cleanTarget == updatedRule.folderName ? "" : cleanTarget
                    updatedRule.knownPrefixes.insert(cleanTarget)
                }
            }

            state.rules[currentIdx] = updatedRule
            state.recentActivity.insert(contentsOf: completed.reversed(), at: 0)
            if state.recentActivity.count > 200 {
                state.recentActivity = Array(state.recentActivity.prefix(200))
            }
            persistAndBroadcast(refreshFSEvents: false)
        } else {
            broadcastSnapshot()
        }

        return await buildSnapshot()
    }

    private nonisolated static func planSeriesAction(
        rule: FolderRule,
        payload: SeriesActionPayloadDTO
    ) -> [PlannedSeriesRename] {
        let targetDirURL: URL
        if payload.relativeSubfolderPath.isEmpty {
            targetDirURL = URL(fileURLWithPath: rule.folderPath, isDirectory: true)
        } else {
            targetDirURL = URL(fileURLWithPath: rule.folderPath, isDirectory: true)
                .appendingPathComponent(payload.relativeSubfolderPath, isDirectory: true)
        }
        let dirPath = targetDirURL.standardizedFileURL.path
        let folderName = targetDirURL.lastPathComponent
        let files = FileSystemRenamer.listDirectRegularFilenames(in: dirPath)

        switch payload.mode {
        case "rename":
            let sourcePrefix = payload.sourcePrefix ?? ""
            let sourceSeparator = payload.sourceSeparator ?? rule.separator
            return SeriesOrganizer.planRenameSeries(
                directoryPath: dirPath,
                filenames: files,
                sourcePrefix: sourcePrefix,
                sourceSeparator: sourceSeparator,
                targetPrefix: payload.targetPrefix,
                targetSeparator: rule.separator,
                zeroPadDigits: rule.zeroPadDigits,
                lowercaseExtension: rule.lowercaseExtension
            )
        case "combine":
            return SeriesOrganizer.planCombineAllSeries(
                directoryPath: dirPath,
                filenames: files,
                folderName: folderName,
                mediaFilter: rule.mediaFilter,
                targetPrefix: payload.targetPrefix,
                targetSeparator: rule.separator,
                zeroPadDigits: rule.zeroPadDigits,
                lowercaseExtension: rule.lowercaseExtension
            )
        default:
            return []
        }
    }

    func previewCapitalizeFolders(ruleID: String) async -> CapitalizationPreviewDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let rule = state.rules.first(where: { $0.id == uuid }) else {
            return CapitalizationPreviewDTO(totalFolders: 0, totalFiles: 0, folderSamples: [], fileSamples: [])
        }

        return await Task.detached(priority: .userInitiated) {
            let rootURL = URL(fileURLWithPath: rule.folderPath, isDirectory: true).standardizedFileURL
            let discovered = FileSystemRenamer.discoverSubfolders(
                in: rule.folderPath,
                includeNested: rule.includeNestedSubfolders
            )
            let folderPlans = CapitalizationPlanner.planSubfolders(
                rootPath: rule.folderPath,
                relativeSubfolders: discovered
            )
            var allFilePlans: [PlannedFileCapitalization] = []
            for rel in discovered {
                let dirURL = rootURL.appendingPathComponent(rel, isDirectory: true)
                let folderName = dirURL.lastPathComponent
                let capitalizedName = CapitalizationPlanner.capitalizeFirstLetter(folderName)
                let files = FileSystemRenamer.listDirectRegularFilenames(in: dirURL.path)
                let matching = CapitalizationPlanner.planMatchingFiles(
                    directoryPath: dirURL.path,
                    relativeSubfolderPath: rel,
                    folderName: folderName,
                    capitalizedFolderName: capitalizedName,
                    filenames: files
                )
                allFilePlans.append(contentsOf: matching)
            }

            let folderSamples = folderPlans.prefix(5).map {
                CapitalizationSampleDTO(original: $0.originalFolderName, capitalized: $0.capitalizedFolderName)
            }
            let fileSamples = allFilePlans.prefix(5).map {
                CapitalizationSampleDTO(original: $0.originalFilename, capitalized: $0.capitalizedFilename)
            }
            return CapitalizationPreviewDTO(
                totalFolders: folderPlans.count,
                totalFiles: allFilePlans.count,
                folderSamples: Array(folderSamples),
                fileSamples: Array(fileSamples)
            )
        }.value
    }

    func executeCapitalizeFolders(ruleID: String, syncFilenames: Bool) async -> AppSnapshotDTO {
        if state.masterFilesLocked {
            lastError = masterLockErrorMessage()
            return await buildAndBroadcastSnapshot()
        }
        guard let uuid = UUID(uuidString: ruleID),
              let ruleIdx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return await buildSnapshot()
        }

        let ruleSnapshot = state.rules[ruleIdx]
        let isEN = state.uiLanguage == "en"

        let (renamedFolders, completedFiles, firstError) = await Task.detached(priority: .userInitiated) {
            () -> ([(oldRel: String, newRel: String, oldName: String, newName: String)], [RenameRecord], String?) in
            let fm = FileManager.default
            let now = Date()
            let batchID = UUID()
            let rootURL = URL(fileURLWithPath: ruleSnapshot.folderPath, isDirectory: true).standardizedFileURL
            let discovered = FileSystemRenamer.discoverSubfolders(
                in: ruleSnapshot.folderPath,
                includeNested: ruleSnapshot.includeNestedSubfolders
            )
            let folderPlans = CapitalizationPlanner.planSubfolders(
                rootPath: ruleSnapshot.folderPath,
                relativeSubfolders: discovered
            )
            let folderPlanByRel = Dictionary(uniqueKeysWithValues: folderPlans.map { ($0.relativePath, $0) })

            var folderMoves: [(oldRel: String, newRel: String, oldName: String, newName: String)] = []
            var fileRecords: [RenameRecord] = []
            var errMsg: String?

            // Process deepest subfolders first so parent renames never invalidate child paths.
            let orderedSubfolders = discovered.sorted { lhs, rhs in
                let lhsDepth = lhs.split(separator: "/").count
                let rhsDepth = rhs.split(separator: "/").count
                if lhsDepth != rhsDepth {
                    return lhsDepth > rhsDepth
                }
                return lhs.localizedStandardCompare(rhs) == .orderedAscending
            }

            for rel in orderedSubfolders {
                let oldDirURL = rootURL.appendingPathComponent(rel, isDirectory: true)
                guard fm.fileExists(atPath: oldDirURL.path) else { continue }

                let folderName = oldDirURL.lastPathComponent
                let capitalizedName = CapitalizationPlanner.capitalizeFirstLetter(folderName)
                let parentURL = oldDirURL.deletingLastPathComponent()
                let newDirURL = parentURL.appendingPathComponent(capitalizedName, isDirectory: true)
                let needsFolderRename = folderPlanByRel[rel] != nil

                var pendingRecordsForDir: [RenameRecord] = []
                if syncFilenames || !needsFolderRename {
                    let files = FileSystemRenamer.listDirectRegularFilenames(in: oldDirURL.path)
                    let filePlans = CapitalizationPlanner.planMatchingFiles(
                        directoryPath: oldDirURL.path,
                        relativeSubfolderPath: rel,
                        folderName: folderName,
                        capitalizedFolderName: capitalizedName,
                        filenames: files
                    )
                    for item in filePlans {
                        let srcURL = oldDirURL.appendingPathComponent(item.originalFilename)
                        let dstURL = oldDirURL.appendingPathComponent(item.capitalizedFilename)
                        guard fm.fileExists(atPath: srcURL.path) else { continue }
                        do {
                            let tmpURL = oldDirURL.appendingPathComponent(".verso-cap-\(UUID().uuidString)")
                            try fm.moveItem(at: srcURL, to: tmpURL)
                            do {
                                try fm.moveItem(at: tmpURL, to: dstURL)
                            } catch {
                                try? fm.moveItem(at: tmpURL, to: srcURL)
                                throw error
                            }
                            pendingRecordsForDir.append(
                                RenameRecord(
                                    ruleID: ruleSnapshot.id,
                                    directoryPath: needsFolderRename ? newDirURL.path : oldDirURL.path,
                                    originalFilename: item.originalFilename,
                                    newFilename: item.capitalizedFilename,
                                    appliedPrefix: capitalizedName,
                                    sequenceNumber: 0,
                                    timestamp: now,
                                    batchID: batchID
                                )
                            )
                        } catch {
                            if errMsg == nil {
                                errMsg = isEN
                                    ? "Could not capitalize \(item.originalFilename): \(error.localizedDescription)"
                                    : "Impossible de mettre en majuscule \(item.originalFilename) : \(error.localizedDescription)"
                            }
                        }
                    }
                }

                if needsFolderRename {
                    do {
                        let tmpDirURL = parentURL.appendingPathComponent(".verso-capdir-\(UUID().uuidString)", isDirectory: true)
                        try fm.moveItem(at: oldDirURL, to: tmpDirURL)
                        do {
                            try fm.moveItem(at: tmpDirURL, to: newDirURL)
                        } catch {
                            try? fm.moveItem(at: tmpDirURL, to: oldDirURL)
                            throw error
                        }

                        let relComponents = rel.split(separator: "/").map(String.init)
                        let newRel: String
                        if relComponents.count <= 1 {
                            newRel = capitalizedName
                        } else {
                            newRel = (relComponents.dropLast() + [capitalizedName]).joined(separator: "/")
                        }
                        folderMoves.append((rel, newRel, folderName, capitalizedName))
                        fileRecords.append(contentsOf: pendingRecordsForDir)
                    } catch {
                        if errMsg == nil {
                            errMsg = isEN
                                ? "Could not capitalize folder \(folderName): \(error.localizedDescription)"
                                : "Impossible de mettre en majuscule le dossier \(folderName) : \(error.localizedDescription)"
                        }
                    }
                } else {
                    fileRecords.append(contentsOf: pendingRecordsForDir)
                }
            }

            return (folderMoves, fileRecords, errMsg)
        }.value

        if let firstError {
            lastError = firstError
        }

        if let currentIdx = state.rules.firstIndex(where: { $0.id == uuid }), (!renamedFolders.isEmpty || !completedFiles.isEmpty) {
            var updatedRule = state.rules[currentIdx]
            var migratedOverrides: [String: SubfolderOverride] = [:]

            for (key, var override) in updatedRule.subfolderOverrides {
                let updatedKey = key
                    .split(separator: "/")
                    .map { CapitalizationPlanner.capitalizeFirstLetter(String($0)) }
                    .joined(separator: "/")
                override.relativePath = updatedKey

                for move in renamedFolders {
                    if override.customPrefix.caseInsensitiveCompare(move.oldName) == .orderedSame
                        && !override.customPrefix.isEmpty {
                        override.customPrefix = move.newName
                    }
                    if override.knownPrefixes.remove(move.oldName) != nil {
                        override.knownPrefixes.insert(move.newName)
                    }
                }
                for rec in completedFiles {
                    if override.baselineFilenames.remove(rec.originalFilename) != nil {
                        override.baselineFilenames.insert(rec.newFilename)
                    }
                }
                migratedOverrides[updatedKey] = override
            }

            updatedRule.subfolderOverrides = migratedOverrides
            state.rules[currentIdx] = updatedRule

            if !completedFiles.isEmpty {
                state.recentActivity.insert(contentsOf: completedFiles.reversed(), at: 0)
                if state.recentActivity.count > 200 {
                    state.recentActivity = Array(state.recentActivity.prefix(200))
                }
            }
            persistAndBroadcast(refreshFSEvents: false)
        } else {
            broadcastSnapshot()
        }

        return await buildSnapshot()
    }

    func createSubfolder(ruleID: String, folderName: String) async -> AppSnapshotDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let rule = state.rules.first(where: { $0.id == uuid }) else {
            return await buildSnapshot()
        }

        let isEN = state.uiLanguage == "en"
        let sanitized = FilenameSanitizer.sanitizePrefix(folderName)
        let finalName = rule.autoNormalizeSubfolders
            ? CapitalizationPlanner.normalizeFolderName(sanitized)
            : sanitized

        guard !finalName.isEmpty else {
            return await buildSnapshot()
        }

        let errorMsg: String? = await Task.detached(priority: .userInitiated) {
            let fm = FileManager.default
            let targetURL = URL(fileURLWithPath: rule.folderPath, isDirectory: true)
                .appendingPathComponent(finalName, isDirectory: true)

            if fm.fileExists(atPath: targetURL.path) {
                return isEN
                    ? "Folder \"\(finalName)\" already exists."
                    : "Le dossier « \(finalName) » existe déjà."
            }

            do {
                try fm.createDirectory(at: targetURL, withIntermediateDirectories: false)
                return nil
            } catch {
                return isEN
                    ? "Could not create folder \"\(finalName)\": \(error.localizedDescription)"
                    : "Impossible de créer le dossier « \(finalName) » : \(error.localizedDescription)"
            }
        }.value

        if let errorMsg {
            lastError = errorMsg
        } else {
            lastError = nil
        }
        broadcastSnapshot()
        return await buildSnapshot()
    }

    func previewRootInbox(ruleID: String) async -> RootInboxPreviewDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let rule = state.rules.first(where: { $0.id == uuid }),
              rule.targetMode == .subfolders else {
            return RootInboxPreviewDTO(
                totalFiles: 0,
                groups: [],
                availableSubfolders: [],
                suggestedNoisePrefix: nil,
                ignoredRootPrefixes: []
            )
        }

        return await Task.detached(priority: .userInitiated) {
            let rootFiles = FileSystemRenamer.listDirectRegularFilenames(in: rule.folderPath)
            let subfolders = FileSystemRenamer.discoverSubfolders(
                in: rule.folderPath,
                includeNested: rule.includeNestedSubfolders
            )
            let plan = InboxRouter.planRootInbox(
                rootFilenames: rootFiles,
                existingSubfolders: subfolders,
                savedRoutes: rule.savedInboxRoutes,
                customNoisePrefixes: rule.ignoredRootPrefixes,
                mediaFilter: rule.mediaFilter
            )
            let suggested = InboxRouter.detectSuggestedNoisePrefix(
                rootFilenames: rootFiles,
                customNoisePrefixes: rule.ignoredRootPrefixes,
                mediaFilter: rule.mediaFilter
            )
            let groups = plan.pendingGroups.map {
                InboxGroupDTO(
                    normalizedKeyword: $0.normalizedKeyword,
                    displayKeyword: $0.displayKeyword,
                    filenames: $0.filenames,
                    suggestedExistingSubfolder: $0.suggestedExistingSubfolder,
                    suggestedNewFolderName: $0.suggestedNewFolderName
                )
            }
            let total = groups.reduce(0) { $0 + $1.filenames.count }
            return RootInboxPreviewDTO(
                totalFiles: total,
                groups: groups,
                availableSubfolders: subfolders,
                suggestedNoisePrefix: suggested,
                ignoredRootPrefixes: rule.ignoredRootPrefixes
            )
        }.value
    }

    func addIgnoredRootPrefix(ruleID: String, prefix: String) async -> RootInboxPreviewDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let idx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return await previewRootInbox(ruleID: ruleID)
        }
        let clean = prefix.trimmingCharacters(in: .newlines)
        if !clean.isEmpty {
            let alreadyExists = state.rules[idx].ignoredRootPrefixes.contains {
                $0.caseInsensitiveCompare(clean) == .orderedSame
            }
            if !alreadyExists {
                state.rules[idx].ignoredRootPrefixes.append(clean)
                persistAndBroadcast(refreshFSEvents: false)
            }
        }
        return await previewRootInbox(ruleID: ruleID)
    }

    func removeIgnoredRootPrefix(ruleID: String, prefix: String) async -> RootInboxPreviewDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let idx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return await previewRootInbox(ruleID: ruleID)
        }
        state.rules[idx].ignoredRootPrefixes.removeAll {
            $0.caseInsensitiveCompare(prefix) == .orderedSame
        }
        persistAndBroadcast(refreshFSEvents: false)
        return await previewRootInbox(ruleID: ruleID)
    }

    func applyRootInboxRouting(_ payload: ApplyInboxRoutingPayloadDTO) async -> AppSnapshotDTO {
        if state.masterFilesLocked {
            lastError = masterLockErrorMessage()
            return await buildAndBroadcastSnapshot()
        }
        guard let uuid = UUID(uuidString: payload.ruleID),
              let ruleIdx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return await buildSnapshot()
        }

        let ruleSnapshot = state.rules[ruleIdx]
        let isEN = state.uiLanguage == "en"

        let (touchedDirs, learnedRoutes, firstError) = await Task.detached(priority: .userInitiated) {
            () -> (Set<String>, [String: String], String?) in
            let fm = FileManager.default
            let rootURL = URL(fileURLWithPath: ruleSnapshot.folderPath, isDirectory: true).standardizedFileURL
            var dirs: Set<String> = []
            var routes: [String: String] = [:]
            var errMsg: String?

            for decision in payload.decisions {
                guard decision.mode == "moveToExisting" || decision.mode == "createAndMove" else {
                    continue
                }

                let targetRel: String
                if decision.mode == "createAndMove" {
                    let cleanName = FilenameSanitizer.sanitizePrefix(
                        CapitalizationPlanner.normalizeFolderName(decision.targetSubfolder)
                    )
                    guard !cleanName.isEmpty else { continue }
                    targetRel = cleanName
                } else {
                    let cleanRel = decision.targetSubfolder.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
                    guard !cleanRel.isEmpty else { continue }
                    targetRel = cleanRel
                }

                let targetDirURL = rootURL.appendingPathComponent(targetRel, isDirectory: true)
                do {
                    if !fm.fileExists(atPath: targetDirURL.path) {
                        try fm.createDirectory(at: targetDirURL, withIntermediateDirectories: true)
                    }
                } catch {
                    if errMsg == nil {
                        errMsg = isEN
                            ? "Could not create folder \(targetRel): \(error.localizedDescription)"
                            : "Impossible de créer le dossier \(targetRel) : \(error.localizedDescription)"
                    }
                    continue
                }

                var movedAny = false
                for filename in decision.filenames {
                    let srcURL = rootURL.appendingPathComponent(filename)
                    guard fm.fileExists(atPath: srcURL.path) else { continue }

                    var dstURL = targetDirURL.appendingPathComponent(filename)
                    if fm.fileExists(atPath: dstURL.path) {
                        let ns = filename as NSString
                        let ext = ns.pathExtension
                        let stem = ext.isEmpty ? filename : ns.deletingPathExtension
                        let unique = ext.isEmpty
                            ? "\(stem)-\(UUID().uuidString.prefix(6))"
                            : "\(stem)-\(UUID().uuidString.prefix(6)).\(ext)"
                        dstURL = targetDirURL.appendingPathComponent(unique)
                    }

                    do {
                        try fm.moveItem(at: srcURL, to: dstURL)
                        movedAny = true
                    } catch {
                        if errMsg == nil {
                            errMsg = isEN
                                ? "Could not move \(filename): \(error.localizedDescription)"
                                : "Impossible de déplacer \(filename) : \(error.localizedDescription)"
                        }
                    }
                }

                if movedAny {
                    dirs.insert(targetDirURL.standardizedFileURL.path)
                }
                if decision.rememberRoute && !decision.normalizedKeyword.isEmpty {
                    routes[decision.normalizedKeyword] = targetRel
                }
            }

            return (dirs, routes, errMsg)
        }.value

        if let firstError {
            lastError = firstError
        }

        if let currentIdx = state.rules.firstIndex(where: { $0.id == uuid }), !learnedRoutes.isEmpty {
            var updatedRule = state.rules[currentIdx]
            for (k, v) in learnedRoutes {
                updatedRule.savedInboxRoutes[k] = v
            }
            state.rules[currentIdx] = updatedRule
            persistAndBroadcast(refreshFSEvents: false)
        }

        if !touchedDirs.isEmpty {
            await processChangedDirectories(touchedDirs, bypassGlobalPause: true)
        } else {
            broadcastSnapshot()
        }

        return await buildSnapshot()
    }

    func previewNumberExisting(ruleID: String, relativeSubfolderPath: String?) async -> NumberExistingPreviewDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let rule = state.rules.first(where: { $0.id == uuid }) else {
            return NumberExistingPreviewDTO(totalFiles: 0, affectedDirectories: 0, samples: [])
        }

        let plans = await Task.detached(priority: .userInitiated) {
            Self.collectNumberExistingPlans(for: rule, relativeSubfolderPath: relativeSubfolderPath)
        }.value

        let uniqueDirs = Set(plans.map(\.directoryPath))
        let samples = plans.prefix(6).map {
            SeriesRenameSampleDTO(originalFilename: $0.originalFilename, newFilename: $0.newFilename)
        }
        return NumberExistingPreviewDTO(
            totalFiles: plans.count,
            affectedDirectories: uniqueDirs.count,
            samples: Array(samples)
        )
    }

    func executeNumberExisting(ruleID: String, relativeSubfolderPath: String?) async -> AppSnapshotDTO {
        if state.masterFilesLocked {
            lastError = masterLockErrorMessage()
            return await buildAndBroadcastSnapshot()
        }
        guard let uuid = UUID(uuidString: ruleID),
              let ruleIdx = state.rules.firstIndex(where: { $0.id == uuid }) else {
            return await buildSnapshot()
        }

        let ruleSnapshot = state.rules[ruleIdx]
        let isEN = state.uiLanguage == "en"

        let (completed, firstError) = await Task.detached(priority: .userInitiated) { () -> ([RenameRecord], String?) in
            let plans = Self.collectNumberExistingPlans(for: ruleSnapshot, relativeSubfolderPath: relativeSubfolderPath)
            guard !plans.isEmpty else { return ([], nil) }

            let batchID = UUID()
            let execResult = FileSystemRenamer.execute(plans)
            let stamped = execResult.completed.map { rec -> RenameRecord in
                var copy = rec
                copy.batchID = batchID
                return copy
            }
            let errMsg = execResult.failures.first.map { failure in
                isEN
                    ? "Could not rename \(failure.planned.originalFilename): \(failure.detail)"
                    : "Impossible de renommer \(failure.planned.originalFilename) : \(failure.detail)"
            }
            return (stamped, errMsg)
        }.value

        if let firstError {
            lastError = firstError
        }

        if let currentIdx = state.rules.firstIndex(where: { $0.id == uuid }), !completed.isEmpty {
            var updatedRule = state.rules[currentIdx]
            for rec in completed {
                if let rel = SequencePlanner.relativeSubpath(rootPath: updatedRule.folderPath, targetDirectoryPath: rec.directoryPath) {
                    if rel.isEmpty {
                        updatedRule.baselineFilenames.remove(rec.originalFilename)
                    } else if var override = updatedRule.subfolderOverrides[rel] {
                        override.baselineFilenames.remove(rec.originalFilename)
                        updatedRule.subfolderOverrides[rel] = override
                    }
                }
            }
            state.rules[currentIdx] = updatedRule
            state.recentActivity.insert(contentsOf: completed.reversed(), at: 0)
            if state.recentActivity.count > 200 {
                state.recentActivity = Array(state.recentActivity.prefix(200))
            }
            persistAndBroadcast(refreshFSEvents: false)
        } else {
            broadcastSnapshot()
        }

        return await buildSnapshot()
    }

    private nonisolated static func collectNumberExistingPlans(
        for rule: FolderRule,
        relativeSubfolderPath: String?
    ) -> [PlannedRename] {
        var targetDirectories: [String] = []

        if let rel = relativeSubfolderPath, !rel.isEmpty {
            let full = URL(fileURLWithPath: rule.folderPath).appendingPathComponent(rel).standardizedFileURL.path
            targetDirectories.append(full)
        } else if rule.targetMode == .directFolder {
            targetDirectories.append(rule.folderPath)
        } else {
            let discovered = FileSystemRenamer.discoverSubfolders(
                in: rule.folderPath,
                includeNested: rule.includeNestedSubfolders
            )
            for rel in discovered {
                let full = URL(fileURLWithPath: rule.folderPath).appendingPathComponent(rel).standardizedFileURL.path
                targetDirectories.append(full)
            }
        }

        var allPlans: [PlannedRename] = []
        for dirPath in targetDirectories {
            let files = FileSystemRenamer.listDirectRegularFilenames(in: dirPath)
            let plan = SequencePlanner.planDirectory(
                rule: rule,
                directoryPath: dirPath,
                existingFilenames: files,
                includeBaseline: true
            )
            allPlans.append(contentsOf: plan.renames)
        }
        return allPlans
    }

    /// Reverts the entire most recent batch of renames (or the single latest rename if unbatched) in one atomic step.
    func undoLatestBatch() async -> AppSnapshotDTO {
        guard let latest = state.recentActivity.first else {
            return await buildSnapshot()
        }

        let targetRecords: [RenameRecord]
        if let batchID = latest.batchID {
            targetRecords = state.recentActivity.filter { $0.batchID == batchID }
        } else {
            targetRecords = [latest]
        }

        if targetRecords.count <= 1 {
            return await undoRename(recordID: latest.id.uuidString)
        }

        let isEN = state.uiLanguage == "en"
        let (revertedIDs, revertedRecords, firstError) = await Task.detached(priority: .userInitiated) {
            () -> (Set<UUID>, [RenameRecord], String?) in
            let fm = FileManager.default
            var doneIDs = Set<UUID>()
            var doneRecords: [RenameRecord] = []
            var errMsg: String?

            for record in targetRecords {
                let existingFiles = FileSystemRenamer.listDirectRegularFilenames(in: record.directoryPath)
                let validation = UndoPlanner.validate(
                    currentFilename: record.newFilename,
                    targetOriginalFilename: record.originalFilename,
                    existingFilenamesInDirectory: existingFiles
                )

                switch validation {
                case .unchanged:
                    doneIDs.insert(record.id)
                    doneRecords.append(record)
                case .sourceMissing:
                    if errMsg == nil {
                        errMsg = isEN
                            ? "Could not undo \(record.newFilename): file no longer exists."
                            : "Impossible d'annuler \(record.newFilename) : fichier introuvable."
                    }
                case .destinationConflict:
                    if errMsg == nil {
                        errMsg = isEN
                            ? "Could not undo \(record.newFilename): \(record.originalFilename) already exists."
                            : "Impossible d'annuler \(record.newFilename) : \(record.originalFilename) existe déjà."
                    }
                case .ready(let requiresTwoStepCaseRename):
                    let dirURL = URL(fileURLWithPath: record.directoryPath, isDirectory: true)
                    let srcURL = dirURL.appendingPathComponent(record.newFilename)
                    let dstURL = dirURL.appendingPathComponent(record.originalFilename)
                    do {
                        if requiresTwoStepCaseRename {
                            let tmpURL = dirURL.appendingPathComponent(".verso-undo-\(UUID().uuidString)")
                            try fm.moveItem(at: srcURL, to: tmpURL)
                            do {
                                try fm.moveItem(at: tmpURL, to: dstURL)
                            } catch {
                                try? fm.moveItem(at: tmpURL, to: srcURL)
                                throw error
                            }
                        } else {
                            try fm.moveItem(at: srcURL, to: dstURL)
                        }
                        doneIDs.insert(record.id)
                        doneRecords.append(record)
                    } catch {
                        if errMsg == nil {
                            errMsg = isEN
                                ? "Undo failed for \(record.newFilename): \(error.localizedDescription)"
                                : "Échec de l'annulation pour \(record.newFilename) : \(error.localizedDescription)"
                        }
                    }
                }
            }
            return (doneIDs, doneRecords, errMsg)
        }.value

        if let firstError {
            lastError = firstError
        } else {
            lastError = nil
        }

        if !revertedRecords.isEmpty {
            for record in revertedRecords {
                if let ruleIdx = state.rules.firstIndex(where: { $0.id == record.ruleID }) ?? state.rules.firstIndex(where: {
                    SequencePlanner.relativeSubpath(rootPath: $0.folderPath, targetDirectoryPath: record.directoryPath) != nil
                }) {
                    var rule = state.rules[ruleIdx]
                    if let rel = SequencePlanner.relativeSubpath(rootPath: rule.folderPath, targetDirectoryPath: record.directoryPath) {
                        if rel.isEmpty {
                            rule.baselineFilenames.insert(record.originalFilename)
                        } else {
                            var override = rule.subfolderOverrides[rel] ?? SubfolderOverride(relativePath: rel)
                            override.baselineFilenames.insert(record.originalFilename)
                            rule.subfolderOverrides[rel] = override
                        }
                    }
                    state.rules[ruleIdx] = rule
                }
            }
            state.recentActivity.removeAll { revertedIDs.contains($0.id) }
            persistAndBroadcast(refreshFSEvents: false)
        } else {
            broadcastSnapshot()
        }

        return await buildSnapshot()
    }

    /// Reverts a recorded rename atomically and registers the restored filename in baseline protection so FSEvents does not re-stamp it.
    func undoRename(recordID: String?) async -> AppSnapshotDTO {
        let targetIndex: Int?
        if let rawID = recordID, !rawID.isEmpty, let uuid = UUID(uuidString: rawID) {
            targetIndex = state.recentActivity.firstIndex(where: { $0.id == uuid })
        } else {
            targetIndex = state.recentActivity.isEmpty ? nil : 0
        }

        guard let idx = targetIndex else {
            return await buildSnapshot()
        }

        let record = state.recentActivity[idx]
        let isEN = state.uiLanguage == "en"

        let outcome: Result<Void, UndoFailure> = await Task.detached(priority: .userInitiated) {
            let existingFiles = FileSystemRenamer.listDirectRegularFilenames(in: record.directoryPath)
            let validation = UndoPlanner.validate(
                currentFilename: record.newFilename,
                targetOriginalFilename: record.originalFilename,
                existingFilenamesInDirectory: existingFiles
            )

            switch validation {
            case .unchanged:
                return .success(())
            case .sourceMissing:
                return .failure(.sourceMissing)
            case .destinationConflict:
                return .failure(.destinationConflict)
            case .ready(let requiresTwoStepCaseRename):
                let fm = FileManager.default
                let dirURL = URL(fileURLWithPath: record.directoryPath, isDirectory: true)
                let srcURL = dirURL.appendingPathComponent(record.newFilename)
                let dstURL = dirURL.appendingPathComponent(record.originalFilename)
                do {
                    if requiresTwoStepCaseRename {
                        let tmpURL = dirURL.appendingPathComponent(".verso-undo-\(UUID().uuidString)")
                        try fm.moveItem(at: srcURL, to: tmpURL)
                        do {
                            try fm.moveItem(at: tmpURL, to: dstURL)
                        } catch {
                            try? fm.moveItem(at: tmpURL, to: srcURL)
                            return .failure(.ioError(error.localizedDescription))
                        }
                    } else {
                        try fm.moveItem(at: srcURL, to: dstURL)
                    }
                    return .success(())
                } catch {
                    return .failure(.ioError(error.localizedDescription))
                }
            }
        }.value

        switch outcome {
        case .success:
            if let ruleIdx = state.rules.firstIndex(where: { $0.id == record.ruleID }) ?? state.rules.firstIndex(where: {
                SequencePlanner.relativeSubpath(rootPath: $0.folderPath, targetDirectoryPath: record.directoryPath) != nil
            }) {
                var rule = state.rules[ruleIdx]
                if let rel = SequencePlanner.relativeSubpath(rootPath: rule.folderPath, targetDirectoryPath: record.directoryPath) {
                    if rel.isEmpty {
                        rule.baselineFilenames.insert(record.originalFilename)
                    } else {
                        var override = rule.subfolderOverrides[rel] ?? SubfolderOverride(relativePath: rel)
                        override.baselineFilenames.insert(record.originalFilename)
                        rule.subfolderOverrides[rel] = override
                    }
                }
                state.rules[ruleIdx] = rule
            }

            state.recentActivity.removeAll { $0.id == record.id }
            lastError = nil
            persistAndBroadcast(refreshFSEvents: false)

        case .failure(let reason):
            switch reason {
            case .sourceMissing:
                lastError = isEN
                    ? "Cannot undo: \(record.newFilename) no longer exists in that folder."
                    : "Impossible d'annuler : \(record.newFilename) n'existe plus dans ce dossier."
            case .destinationConflict:
                lastError = isEN
                    ? "Cannot undo: \(record.originalFilename) already exists in that folder."
                    : "Impossible d'annuler : \(record.originalFilename) existe déjà dans ce dossier."
            case .ioError(let detail):
                lastError = isEN
                    ? "Undo failed for \(record.newFilename): \(detail)"
                    : "Échec de l'annulation pour \(record.newFilename) : \(detail)"
            }
            broadcastSnapshot()
        }

        return await buildSnapshot()
    }

    private enum UndoFailure: Error, Sendable {
        case sourceMissing
        case destinationConflict
        case ioError(String)
    }

    private nonisolated static func parseWhitespaceKinds(_ names: [String]?) -> Set<WhitespaceIssueKind> {
        guard let names else {
            return Set(WhitespaceIssueKind.allCases)
        }
        return Set(names.compactMap(WhitespaceIssueKind.init(rawValue:)))
    }

    private nonisolated static func collectWhitespaceCleanupPlans(
        for rule: FolderRule,
        relativeSubfolderPath: String?,
        allowedKinds: Set<WhitespaceIssueKind> = Set(WhitespaceIssueKind.allCases)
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
            let dirPlans = WhitespaceCleaner.planDirectoryCleanup(
                directoryPath: dirPath,
                filenames: files,
                allowedKinds: allowedKinds
            )
            allPlans.append(contentsOf: dirPlans)
        }
        return allPlans
    }

    func setGlobalPause(_ paused: Bool) async -> AppSnapshotDTO {
        state.isGloballyPaused = paused
        return await persistAndReturnSnapshot(refreshFSEvents: true)
    }

    func setShowMenuBarExtra(_ visible: Bool) async -> AppSnapshotDTO {
        state.showMenuBarExtra = visible
        if !visible {
            // Ensure app remains accessible in the Dock whenever menu bar extra is hidden.
            NSApp.setActivationPolicy(.regular)
        }
        return await persistAndReturnSnapshot(refreshFSEvents: false)
    }

    func setLanguage(_ language: String) async -> AppSnapshotDTO {
        state.uiLanguage = language == "en" ? "en" : "fr"
        return await persistAndReturnSnapshot(refreshFSEvents: false)
    }

    func setLaunchAtLogin(_ enabled: Bool) async -> AppSnapshotDTO {
        do {
            if enabled {
                try SMAppService.mainApp.register()
            } else {
                try await SMAppService.mainApp.unregister()
            }
        } catch {
            lastError = state.uiLanguage == "en"
                ? "Could not update Launch at Login: \(error.localizedDescription)"
                : "Impossible de modifier le lancement au démarrage : \(error.localizedDescription)"
        }
        broadcastSnapshot()
        return await buildSnapshot()
    }

    func clearActivity() async -> AppSnapshotDTO {
        state.recentActivity.removeAll()
        return await persistAndReturnSnapshot(refreshFSEvents: false)
    }

    func inspectMedia(filePath: String) async -> MediaMetadataSummary? {
        await Task.detached(priority: .userInitiated) {
            MediaMetadataInspector.inspect(filePath: filePath)
        }.value
    }

    /// Lists all photos/videos in a watched folder or subfolder.
    /// When `fastOnly` is true, returns Phase-1 entries + cached metadata in <15 ms (never downloading iCloud-evicted files)
    /// and streams uncached local EXIF/XMP metadata in background batches over `__VERSO_PUSH_MEDIA_BATCH__`.
    func listFolderMedia(
        ruleID: String,
        relativeSubfolderPath: String?,
        recursive: Bool = true,
        fastOnly: Bool = false
    ) async -> [MediaMetadataSummary] {
        guard let uuid = UUID(uuidString: ruleID),
              let rule = state.rules.first(where: { $0.id == uuid }) else {
            return []
        }

        let rootURL = URL(fileURLWithPath: rule.folderPath, isDirectory: true).standardizedFileURL
        let targetDirURL: URL
        if let rel = relativeSubfolderPath, !rel.isEmpty {
            targetDirURL = rootURL.appendingPathComponent(rel, isDirectory: true).standardizedFileURL
        } else {
            targetDirURL = rootURL
        }
        let dirPath = targetDirURL.path
        let rootPath = rootURL.path

        if fastOnly {
            mediaStreamTask?.cancel()
            let (fastItems, uncachedCandidates) = await Task.detached(priority: .userInitiated) {
                () -> ([MediaMetadataSummary], [(path: String, relativeFolder: String)]) in
                let candidates: [(path: String, relativeFolder: String)]
                if recursive {
                    candidates = Self.collectMediaPathsRecursively(under: targetDirURL, rootPath: rootPath)
                } else {
                    candidates = Self.collectDirectMediaPaths(in: dirPath, relativeFolder: relativeSubfolderPath ?? "")
                }

                var items: [MediaMetadataSummary] = []
                var misses: [(path: String, relativeFolder: String)] = []
                items.reserveCapacity(candidates.count)

                for cand in candidates {
                    let url = URL(fileURLWithPath: cand.path)
                    if let summary = MediaMetadataInspector.fastSummary(fileURL: url, relativeFolder: cand.relativeFolder) {
                        items.append(summary)
                        if !summary.metadataLoaded && !summary.isCloudEvicted {
                            misses.append(cand)
                        }
                    }
                }
                let sorted = Self.sortMediaSummaries(items)
                return (sorted, misses)
            }.value

            if !uncachedCandidates.isEmpty {
                startBackgroundMetadataStream(ruleID: ruleID, candidates: uncachedCandidates)
            }
            return fastItems
        }

        return await Task.detached(priority: .userInitiated) {
            let candidates: [(path: String, relativeFolder: String)]
            if recursive {
                candidates = Self.collectMediaPathsRecursively(under: targetDirURL, rootPath: rootPath)
            } else {
                candidates = Self.collectDirectMediaPaths(in: dirPath, relativeFolder: relativeSubfolderPath ?? "")
            }
            return await Self.inspectMediaConcurrently(candidates)
        }.value
    }

    private func startBackgroundMetadataStream(
        ruleID: String,
        candidates: [(path: String, relativeFolder: String)]
    ) {
        mediaStreamTask?.cancel()
        mediaStreamTask = Task { @MainActor [weak self] in
            let chunkSize = 24
            var offset = 0
            while offset < candidates.count {
                if Task.isCancelled { return }
                let end = min(offset + chunkSize, candidates.count)
                let slice = Array(candidates[offset..<end])
                offset = end

                let inspected = await Task.detached(priority: .utility) {
                    await Self.inspectMediaConcurrently(slice, maxConcurrency: 6)
                }.value

                if Task.isCancelled { return }
                guard let self else { return }
                let event = MediaMetadataBatchEventDTO(
                    ruleID: ruleID,
                    items: inspected,
                    isComplete: offset >= candidates.count
                )
                for observer in self.mediaBatchObservers.values {
                    observer(event)
                }
            }
        }
    }

    private nonisolated static func collectDirectMediaPaths(
        in dirPath: String,
        relativeFolder: String
    ) -> [(path: String, relativeFolder: String)] {
        guard let entries = try? FileManager.default.contentsOfDirectory(atPath: dirPath) else {
            return []
        }
        var results: [(path: String, relativeFolder: String)] = []
        for rawName in entries {
            let displayName = MediaMetadataInspector.extractICloudStubRealName(rawName) ?? rawName
            if MediaKind.isHiddenOrTemporary(filename: displayName) { continue }
            let kind = MediaKind.classify(filename: displayName)
            if kind != .photo && kind != .video { continue }
            let fullPath = URL(fileURLWithPath: dirPath, isDirectory: true)
                .appendingPathComponent(rawName).standardizedFileURL.path
            results.append((fullPath, relativeFolder))
        }
        return results
    }

    private nonisolated static func collectMediaPathsRecursively(
        under targetDirURL: URL,
        rootPath: String
    ) -> [(path: String, relativeFolder: String)] {
        let fm = FileManager.default
        guard let enumerator = fm.enumerator(
            at: targetDirURL,
            includingPropertiesForKeys: [.isRegularFileKey, .isDirectoryKey],
            options: [.skipsPackageDescendants]
        ) else {
            return []
        }

        var items: [(path: String, relativeFolder: String)] = []
        for case let fileURL as URL in enumerator {
            let rawName = fileURL.lastPathComponent
            let stubRealName = MediaMetadataInspector.extractICloudStubRealName(rawName)

            // Skip hidden directories & dot-files EXCEPT legacy `.filename.ext.icloud` placeholders
            if rawName.hasPrefix(".") && stubRealName == nil {
                if (try? fileURL.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true {
                    enumerator.skipDescendants()
                }
                continue
            }

            guard let vals = try? fileURL.resourceValues(forKeys: [.isRegularFileKey]),
                  vals.isRegularFile == true else {
                continue
            }
            let displayName = stubRealName ?? rawName
            if MediaKind.isHiddenOrTemporary(filename: displayName) { continue }
            let kind = MediaKind.classify(filename: displayName)
            if kind != .photo && kind != .video { continue }

            let standardized = fileURL.standardizedFileURL
            let parentDir = standardized.deletingLastPathComponent().path
            let relFolder: String
            if parentDir == rootPath {
                relFolder = ""
            } else if parentDir.hasPrefix(rootPath + "/") {
                relFolder = String(parentDir.dropFirst(rootPath.count + 1))
            } else {
                relFolder = ""
            }
            items.append((standardized.path, relFolder))
        }
        return items
    }

    private nonisolated static func sortMediaSummaries(_ list: [MediaMetadataSummary]) -> [MediaMetadataSummary] {
        list.sorted { lhs, rhs in
            if lhs.relativeFolder != rhs.relativeFolder {
                return lhs.relativeFolder.localizedStandardCompare(rhs.relativeFolder) == .orderedAscending
            }
            return lhs.filename.localizedStandardCompare(rhs.filename) == .orderedAscending
        }
    }

    private nonisolated static func inspectMediaConcurrently(
        _ candidates: [(path: String, relativeFolder: String)],
        maxConcurrency: Int = 8
    ) async -> [MediaMetadataSummary] {
        guard !candidates.isEmpty else { return [] }
        let results: [MediaMetadataSummary] = await withTaskGroup(of: MediaMetadataSummary?.self) { group in
            var nextIdx = 0
            var collected: [MediaMetadataSummary] = []
            collected.reserveCapacity(candidates.count)

            while nextIdx < min(maxConcurrency, candidates.count) {
                let item = candidates[nextIdx]
                nextIdx += 1
                group.addTask {
                    MediaMetadataInspector.inspect(filePath: item.path, relativeFolder: item.relativeFolder)
                }
            }

            while let maybe = await group.next() {
                if let summary = maybe {
                    collected.append(summary)
                }
                if nextIdx < candidates.count {
                    let item = candidates[nextIdx]
                    nextIdx += 1
                    group.addTask {
                        MediaMetadataInspector.inspect(filePath: item.path, relativeFolder: item.relativeFolder)
                    }
                }
            }
            return collected
        }

        return sortMediaSummaries(results)
    }

    /// Applies a metadata patch (date, GPS, location, people, face regions, caption) across multiple selected photos with Undo capture.
    func applyMetadataBatch(_ payload: ApplyMetadataBatchPayloadDTO) async -> ApplyMetadataBatchResultDTO {
        if state.masterFilesLocked {
            let msg = masterLockErrorMessage()
            lastError = msg
            broadcastSnapshot()
            return ApplyMetadataBatchResultDTO(
                updatedCount: 0,
                failedCount: payload.filePaths.count,
                firstError: msg,
                canUndoMetadata: !lastMetadataUndoBatch.isEmpty
            )
        }
        let paths = payload.filePaths
        let basePatch = payload.patch
        let affectedDirs = Set(paths.map {
            URL(fileURLWithPath: $0).deletingLastPathComponent().standardizedFileURL.path
        })
        inFlightDirectories.formUnion(affectedDirs)
        defer {
            let suppressUntil = Date().addingTimeInterval(2.5)
            for dir in affectedDirs {
                inFlightDirectories.remove(dir)
                suppressedMetadataDirectories[dir] = suppressUntil
            }
        }

        let (updated, failed, firstErr, undoItems, refreshedItems) = await Task.detached(priority: .userInitiated) {
            () -> (Int, Int, String?, [(filePath: String, previousPatch: MediaMetadataPatch)], [MediaMetadataSummary]) in
            var okCount = 0
            var failCount = 0
            var errText: String?
            var backups: [(filePath: String, previousPatch: MediaMetadataPatch)] = []
            var refreshed: [MediaMetadataSummary] = []

            // Fast batch path when applying a uniform non-face metadata patch across multiple photos
            if paths.count > 1 && basePatch.faceRegions == nil {
                var prePatches: [(filePath: String, previousPatch: MediaMetadataPatch, relFolder: String)] = []
                for path in paths {
                    let before = MediaMetadataInspector.inspect(filePath: path, allowCloudDownload: true)
                    let prevPatch = MediaMetadataPatch(
                        exifDateString: before?.captureDateRaw ?? "",
                        iptcDateString: nil,
                        gps: before?.gps,
                        city: before?.city ?? "",
                        state: before?.state ?? "",
                        country: before?.country ?? "",
                        sublocation: before?.sublocation ?? "",
                        caption: before?.caption ?? "",
                        people: before?.people ?? [],
                        faceRegions: before?.faceRegions ?? []
                    )
                    prePatches.append((path, prevPatch, before?.relativeFolder ?? ""))
                }
                do {
                    try MediaMetadataWriter.applyBatch(basePatch, toFilePaths: paths)
                    okCount = paths.count
                    backups = prePatches.map { ($0.filePath, $0.previousPatch) }
                    for item in prePatches {
                        if let after = MediaMetadataInspector.inspect(
                            filePath: item.filePath,
                            relativeFolder: item.relFolder,
                            allowCloudDownload: true
                        ) {
                            refreshed.append(after)
                        }
                    }
                    return (okCount, 0, nil, backups, refreshed)
                } catch {
                    // Fall through to per-file writes so partial progress and exact errors are captured
                }
            }

            for path in paths {
                let before = MediaMetadataInspector.inspect(filePath: path, allowCloudDownload: true)
                let prevPatch = MediaMetadataPatch(
                    exifDateString: before?.captureDateRaw ?? "",
                    iptcDateString: nil,
                    gps: before?.gps,
                    city: before?.city ?? "",
                    state: before?.state ?? "",
                    country: before?.country ?? "",
                    sublocation: before?.sublocation ?? "",
                    caption: before?.caption ?? "",
                    people: before?.people ?? [],
                    faceRegions: before?.faceRegions ?? []
                )

                // If faceRegions were updated without an explicit people list, merge named faces into keywords automatically.
                var effectivePatch = basePatch
                if let faces = basePatch.faceRegions, basePatch.people == nil {
                    let faceNames = faces
                        .map { $0.name.trimmingCharacters(in: .whitespacesAndNewlines) }
                        .filter { !$0.isEmpty }
                    if !faceNames.isEmpty {
                        var merged = before?.people ?? []
                        for name in faceNames where !merged.contains(where: { $0.caseInsensitiveCompare(name) == .orderedSame }) {
                            merged.append(name)
                        }
                        effectivePatch.people = merged
                    }
                }

                do {
                    try MediaMetadataWriter.apply(effectivePatch, toFilePath: path)
                    okCount += 1
                    backups.append((path, prevPatch))
                    if let after = MediaMetadataInspector.inspect(
                        filePath: path,
                        relativeFolder: before?.relativeFolder ?? "",
                        allowCloudDownload: true
                    ) {
                        refreshed.append(after)
                    }
                } catch {
                    failCount += 1
                    if errText == nil {
                        errText = error.localizedDescription
                    }
                }
            }
            return (okCount, failCount, errText, backups, refreshed)
        }.value

        if !undoItems.isEmpty {
            lastMetadataUndoBatch = undoItems
        }
        if let firstErr {
            lastError = firstErr
            broadcastSnapshot()
        }

        return ApplyMetadataBatchResultDTO(
            updatedCount: updated,
            failedCount: failed,
            firstError: firstErr,
            canUndoMetadata: !lastMetadataUndoBatch.isEmpty,
            updatedItems: refreshedItems
        )
    }

    func undoMetadataBatch() async -> ApplyMetadataBatchResultDTO {
        let items = lastMetadataUndoBatch
        guard !items.isEmpty else {
            return ApplyMetadataBatchResultDTO(
                updatedCount: 0,
                failedCount: 0,
                firstError: nil,
                canUndoMetadata: false
            )
        }
        lastMetadataUndoBatch = []
        let affectedDirs = Set(items.map {
            URL(fileURLWithPath: $0.filePath).deletingLastPathComponent().standardizedFileURL.path
        })
        inFlightDirectories.formUnion(affectedDirs)
        defer {
            let suppressUntil = Date().addingTimeInterval(2.5)
            for dir in affectedDirs {
                inFlightDirectories.remove(dir)
                suppressedMetadataDirectories[dir] = suppressUntil
            }
        }

        let (updated, failed, firstErr, refreshedItems) = await Task.detached(priority: .userInitiated) {
            () -> (Int, Int, String?, [MediaMetadataSummary]) in
            var okCount = 0
            var failCount = 0
            var errText: String?
            var refreshed: [MediaMetadataSummary] = []
            for item in items {
                do {
                    try MediaMetadataWriter.apply(item.previousPatch, toFilePath: item.filePath)
                    okCount += 1
                    if let after = MediaMetadataInspector.inspect(filePath: item.filePath, allowCloudDownload: true) {
                        refreshed.append(after)
                    }
                } catch {
                    failCount += 1
                    if errText == nil {
                        errText = error.localizedDescription
                    }
                }
            }
            return (okCount, failCount, errText, refreshed)
        }.value

        return ApplyMetadataBatchResultDTO(
            updatedCount: updated,
            failedCount: failed,
            firstError: firstErr,
            canUndoMetadata: false,
            updatedItems: refreshedItems
        )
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
        if state.masterFilesLocked {
            return
        }
        if state.isGloballyPaused && !bypassGlobalPause {
            return
        }

        var didMutate = false
        var retryDirectories = Set<String>()
        var routedTargetDirectories = Set<String>()

        let now = Date()
        suppressedMetadataDirectories = suppressedMetadataDirectories.filter { $0.value > now }

        for rawDirPath in directories.sorted() {
            var dirPath = rawDirPath
            if inFlightDirectories.contains(dirPath) {
                continue
            }
            if !bypassGlobalPause,
               let suppressedUntil = suppressedMetadataDirectories[dirPath],
               suppressedUntil > now {
                continue
            }

            guard let matchingRule = bestMatchingRule(forDirectory: dirPath),
                  matchingRule.isEnabled else {
                continue
            }

            // Auto-route files dropped directly in the parent root when a confirmed keyword route exists.
            if matchingRule.targetMode == .subfolders,
               let rel = SequencePlanner.relativeSubpath(rootPath: matchingRule.folderPath, targetDirectoryPath: dirPath),
               rel.isEmpty {
                let rootFiles = FileSystemRenamer.listDirectRegularFilenames(in: dirPath)
                if rootFiles.contains(where: { MediaKind.temporaryExtensions.contains(URL(fileURLWithPath: $0).pathExtension.lowercased()) }) {
                    retryDirectories.insert(dirPath)
                }
                let subfolders = FileSystemRenamer.discoverSubfolders(
                    in: matchingRule.folderPath,
                    includeNested: matchingRule.includeNestedSubfolders
                )
                let inboxPlan = InboxRouter.planRootInbox(
                    rootFilenames: rootFiles,
                    existingSubfolders: subfolders,
                    savedRoutes: matchingRule.savedInboxRoutes,
                    customNoisePrefixes: matchingRule.ignoredRootPrefixes,
                    mediaFilter: matchingRule.mediaFilter
                )
                if !inboxPlan.autoRoutes.isEmpty {
                    let candidates = inboxPlan.autoRoutes.map(\.filename)
                    let (stableSet, pendingSet) = await FileWriteStabilizer.partitionStableFiles(
                        directoryPath: dirPath,
                        candidateFilenames: candidates,
                        windowMilliseconds: 220
                    )
                    if !pendingSet.isEmpty {
                        retryDirectories.insert(dirPath)
                    }
                    let readyRoutes = inboxPlan.autoRoutes.filter { stableSet.contains($0.filename) }
                    if !readyRoutes.isEmpty {
                        let rootURL = URL(fileURLWithPath: dirPath, isDirectory: true)
                        let movedDirs: Set<String> = await Task.detached(priority: .userInitiated) {
                            let fm = FileManager.default
                            var touched: Set<String> = []
                            for route in readyRoutes {
                                let srcURL = rootURL.appendingPathComponent(route.filename)
                                let targetDirURL = rootURL.appendingPathComponent(route.targetRelativeSubfolder, isDirectory: true)
                                guard fm.fileExists(atPath: srcURL.path),
                                      fm.fileExists(atPath: targetDirURL.path) else { continue }
                                var dstURL = targetDirURL.appendingPathComponent(route.filename)
                                if fm.fileExists(atPath: dstURL.path) {
                                    let ns = route.filename as NSString
                                    let ext = ns.pathExtension
                                    let stem = ext.isEmpty ? route.filename : ns.deletingPathExtension
                                    let unique = ext.isEmpty
                                        ? "\(stem)-\(UUID().uuidString.prefix(6))"
                                        : "\(stem)-\(UUID().uuidString.prefix(6)).\(ext)"
                                    dstURL = targetDirURL.appendingPathComponent(unique)
                                }
                                if (try? fm.moveItem(at: srcURL, to: dstURL)) != nil {
                                    touched.insert(targetDirURL.standardizedFileURL.path)
                                }
                            }
                            return touched
                        }.value
                        if !movedDirs.isEmpty {
                            routedTargetDirectories.formUnion(movedDirs)
                            didMutate = true
                        }
                    }
                }
                continue
            }

            // Optionally auto-normalize newly added subfolder names (capitalize first letter + trim stray spaces).
            if matchingRule.targetMode == .subfolders,
               matchingRule.autoNormalizeSubfolders,
               let rel = SequencePlanner.relativeSubpath(rootPath: matchingRule.folderPath, targetDirectoryPath: dirPath),
               !rel.isEmpty {
                let currentURL = URL(fileURLWithPath: dirPath, isDirectory: true).standardizedFileURL
                let currentName = currentURL.lastPathComponent
                let normalizedName = CapitalizationPlanner.normalizeFolderName(currentName)
                if normalizedName != currentName {
                    let parentURL = currentURL.deletingLastPathComponent()
                    let targetURL = parentURL.appendingPathComponent(normalizedName, isDirectory: true)
                    let renamedPath: String? = await Task.detached(priority: .userInitiated) {
                        let fm = FileManager.default
                        guard fm.fileExists(atPath: currentURL.path) else { return nil }
                        let caseOnly = currentName.caseInsensitiveCompare(normalizedName) == .orderedSame
                        if !caseOnly && fm.fileExists(atPath: targetURL.path) {
                            return nil
                        }
                        do {
                            if caseOnly {
                                let tmpURL = parentURL.appendingPathComponent(".verso-autonorm-\(UUID().uuidString)", isDirectory: true)
                                try fm.moveItem(at: currentURL, to: tmpURL)
                                do {
                                    try fm.moveItem(at: tmpURL, to: targetURL)
                                } catch {
                                    try? fm.moveItem(at: tmpURL, to: currentURL)
                                    return nil
                                }
                            } else {
                                try fm.moveItem(at: currentURL, to: targetURL)
                            }
                            return targetURL.path
                        } catch {
                            return nil
                        }
                    }.value

                    if let updatedPath = renamedPath {
                        dirPath = updatedPath
                        didMutate = true
                    }
                }
            }

            inFlightDirectories.insert(dirPath)
            defer { inFlightDirectories.remove(dirPath) }

            let allFiles = FileSystemRenamer.listDirectRegularFilenames(in: dirPath)
            if allFiles.contains(where: { MediaKind.temporaryExtensions.contains(URL(fileURLWithPath: $0).pathExtension.lowercased()) }) {
                retryDirectories.insert(dirPath)
            }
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
                let batchID = execResult.completed.count > 1 ? UUID() : nil
                let stampedRecords = execResult.completed.map { rec -> RenameRecord in
                    var copy = rec
                    copy.batchID = batchID
                    return copy
                }
                state.recentActivity.insert(contentsOf: stampedRecords.reversed(), at: 0)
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

        if !routedTargetDirectories.isEmpty {
            await processChangedDirectories(routedTargetDirectories, bypassGlobalPause: bypassGlobalPause)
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

    private func persistAndReturnSnapshot(refreshFSEvents: Bool) async -> AppSnapshotDTO {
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
        return await buildAndBroadcastSnapshot()
    }

    private func buildAndBroadcastSnapshot() async -> AppSnapshotDTO {
        snapshotBroadcastTask?.cancel()
        snapshotBroadcastTask = nil
        for observer in stateChangeObservers.values {
            observer()
        }
        let snap = await buildSnapshot()
        for observer in snapshotObservers.values {
            observer(snap)
        }
        return snap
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
        for observer in stateChangeObservers.values {
            observer()
        }
        guard !snapshotObservers.isEmpty else { return }
        snapshotBroadcastTask?.cancel()
        snapshotBroadcastTask = Task { @MainActor [weak self] in
            guard let self else { return }
            let snap = await self.buildSnapshot()
            guard !Task.isCancelled else { return }
            for observer in self.snapshotObservers.values {
                observer(snap)
            }
        }
    }

    private nonisolated static func buildAllRuleDTOs(_ rules: [FolderRule]) async -> [FolderRuleDTO] {
        if rules.count <= 1 {
            return rules.map { buildRuleDTO($0) }
        }
        return await withTaskGroup(of: (Int, FolderRuleDTO).self) { group in
            for (index, rule) in rules.enumerated() {
                group.addTask {
                    (index, buildRuleDTO(rule))
                }
            }
            var indexed: [(Int, FolderRuleDTO)] = []
            indexed.reserveCapacity(rules.count)
            for await pair in group {
                indexed.append(pair)
            }
            return indexed.sorted { $0.0 < $1.0 }.map(\.1)
        }
    }

    private nonisolated static func buildRuleDTO(_ rule: FolderRule) -> FolderRuleDTO {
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

                let detectedSeriesDTOs = (detected?.detectedSeries ?? []).map { s in
                    DetectedSeriesDTO(
                        prefix: s.prefix,
                        separator: s.separator,
                        zeroPadDigits: s.zeroPadDigits,
                        fileCount: s.fileCount,
                        minNumber: s.minNumber,
                        maxNumber: s.maxNumber
                    )
                }

                let unnumberedCount = SequencePlanner.planDirectory(
                    rule: rule,
                    directoryPath: fullURL.path,
                    existingFilenames: files,
                    includeBaseline: true
                ).renames.count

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
                        detectedSeries: detectedSeriesDTOs,
                        mediaFileCount: mediaCount,
                        unnumberedFileCount: unnumberedCount,
                        nextSequencePreview: nextPreview
                    )
                )
            }
        }

        let rootInboxCount: Int
        if rule.targetMode == .subfolders && isReadable {
            let discoveredNames = subfolderDTOs.map(\.relativePath)
            let inboxPlan = InboxRouter.planRootInbox(
                rootFilenames: directFiles,
                existingSubfolders: discoveredNames,
                savedRoutes: rule.savedInboxRoutes,
                customNoisePrefixes: rule.ignoredRootPrefixes,
                mediaFilter: rule.mediaFilter
            )
            rootInboxCount = inboxPlan.pendingGroups.reduce(0) { $0 + $1.filenames.count }
        } else {
            rootInboxCount = 0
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
            autoNormalizeSubfolders: rule.autoNormalizeSubfolders,
            knownPrefixes: rule.knownPrefixes.sorted(),
            directNextSequencePreview: directPreview,
            rootInboxCount: rootInboxCount,
            discoveredSubfolders: subfolderDTOs
        )
    }

    private nonisolated static func computeNextStampPreview(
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

    func searchPlaces(query: String, language: String) async -> [PlaceSuggestionDTO] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= 3 else { return [] }
        return await Self.fetchNominatimPlaces(trimmedQuery: trimmed, language: language)
    }

    private struct NominatimAddressPayload: Decodable, Sendable {
        let tourism: String?
        let museum: String?
        let amenity: String?
        let leisure: String?
        let historic: String?
        let building: String?
        let neighbourhood: String?
        let suburb: String?
        let city: String?
        let town: String?
        let village: String?
        let municipality: String?
        let state: String?
        let country: String?
    }

    private struct NominatimResultPayload: Decodable, Sendable {
        let place_id: Int
        let name: String?
        let display_name: String
        let lat: String
        let lon: String
        let address: NominatimAddressPayload?
    }

    private nonisolated static func firstNonEmptyString(_ candidates: [String?]) -> String? {
        for candidate in candidates {
            if let value = candidate?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty {
                return value
            }
        }
        return nil
    }

    private nonisolated static func fetchNominatimPlaces(
        trimmedQuery: String,
        language: String
    ) async -> [PlaceSuggestionDTO] {
        guard var components = URLComponents(string: "https://nominatim.openstreetmap.org/search") else {
            return []
        }
        components.queryItems = [
            URLQueryItem(name: "format", value: "jsonv2"),
            URLQueryItem(name: "addressdetails", value: "1"),
            URLQueryItem(name: "limit", value: "6"),
            URLQueryItem(name: "q", value: trimmedQuery)
        ]
        guard let url = components.url else { return [] }

        var request = URLRequest(url: url)
        request.timeoutInterval = 8
        request.setValue("Verso/1.0 (https://github.com/coredium98/Verso)", forHTTPHeaderField: "User-Agent")
        request.setValue(language == "en" ? "en" : "fr", forHTTPHeaderField: "Accept-Language")

        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                return []
            }
            let decoded = try JSONDecoder().decode([NominatimResultPayload].self, from: data)
            var results: [PlaceSuggestionDTO] = []
            results.reserveCapacity(decoded.count)

            for item in decoded {
                guard let lat = Double(item.lat), let lon = Double(item.lon) else { continue }
                let addr = item.address
                let city = firstNonEmptyString([
                    addr?.city,
                    addr?.town,
                    addr?.village,
                    addr?.municipality
                ]) ?? ""
                let state = addr?.state ?? ""
                let country = addr?.country ?? ""
                let poiCandidate = firstNonEmptyString([
                    item.name,
                    addr?.museum,
                    addr?.tourism,
                    addr?.historic,
                    addr?.amenity,
                    addr?.leisure,
                    addr?.building
                ])
                let sublocation: String?
                if let poi = poiCandidate,
                   poi.caseInsensitiveCompare(city) != .orderedSame,
                   poi.caseInsensitiveCompare(country) != .orderedSame {
                    sublocation = poi
                } else {
                    sublocation = nil
                }
                let resolvedCity = city.isEmpty ? (sublocation ?? trimmedQuery) : city
                results.append(
                    PlaceSuggestionDTO(
                        id: "osm:\(item.place_id)",
                        label: item.display_name,
                        city: resolvedCity,
                        state: state,
                        country: country,
                        sublocation: sublocation,
                        latitude: lat,
                        longitude: lon,
                        source: "openstreetmap"
                    )
                )
            }
            return results
        } catch {
            return []
        }
    }

    func detectFaces(filePath: String) async -> [FaceRegion] {
        return await Task.detached(priority: .userInitiated) {
            FaceDetector.detectFaces(inFilePath: filePath)
        }.value
    }

    func searchContacts(query: String) async -> [String] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= 2 else { return [] }

        let status = CNContactStore.authorizationStatus(for: .contacts)
        let store = CNContactStore()

        if status == .notDetermined {
            let granted = (try? await store.requestAccess(for: .contacts)) ?? false
            if !granted { return [] }
        } else if status != .authorized {
            return []
        }

        return await Task.detached(priority: .userInitiated) { () -> [String] in
            let localStore = CNContactStore()
            let keys: [CNKeyDescriptor] = [
                CNContactGivenNameKey as CNKeyDescriptor,
                CNContactFamilyNameKey as CNKeyDescriptor,
                CNContactNicknameKey as CNKeyDescriptor,
                CNContactOrganizationNameKey as CNKeyDescriptor,
                CNContactRelationsKey as CNKeyDescriptor,
            ]
            let needle = trimmed.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: .current)
            let request = CNContactFetchRequest(keysToFetch: keys)
            var seen = Set<String>()
            var names: [String] = []

            let appendUnique: (String) -> Void = { value in
                let clean = value.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !clean.isEmpty else { return }
                if seen.insert(clean.lowercased()).inserted {
                    names.append(clean)
                }
            }

            try? localStore.enumerateContacts(with: request) { contact, stop in
                let full = [contact.givenName, contact.familyName]
                    .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                    .filter { !$0.isEmpty }
                    .joined(separator: " ")
                let nick = contact.nickname.trimmingCharacters(in: .whitespacesAndNewlines)
                let org = contact.organizationName.trimmingCharacters(in: .whitespacesAndNewlines)
                let relationStrings = contact.contactRelations.map { rel in
                    let lbl = CNLabeledValue<NSString>.localizedString(forLabel: rel.label ?? "")
                    return "\(lbl) \(rel.value.name)"
                }

                let searchable = ([full, nick, org] + relationStrings)
                    .joined(separator: " ")
                    .folding(options: [.caseInsensitive, .diacriticInsensitive], locale: .current)

                guard searchable.contains(needle) else { return }

                if !full.isEmpty {
                    appendUnique(full)
                }
                if !nick.isEmpty, nick.caseInsensitiveCompare(full) != .orderedSame {
                    appendUnique(nick)
                }
                if full.isEmpty && nick.isEmpty && !org.isEmpty {
                    appendUnique(org)
                }

                if names.count >= 12 {
                    stop.pointee = true
                }
            }
            return names
        }.value
    }

    func createContact(_ payload: CreateContactPayloadDTO) async -> CreateContactResultDTO {
        await AppleContactsService.createContact(payload, language: state.uiLanguage)
    }

    /// Runs biometric face detection + scan OCR/scene indexing strictly once in the background at application launch
    /// (and when a new root folder is added), so navigating between subfolders is 100% instant and never runs Vision/CoreML.
    private func scheduleStartupAIIndexingPass() {
        guard !aiIndexPaused else { return }
        let rulesSnapshot = state.rules.filter { $0.isEnabled }
        guard !rulesSnapshot.isEmpty else { return }

        startupAIIndexTask?.cancel()
        startupAIIndexTask = Task.detached(priority: .utility) { [weak self] in
            // Brief startup yield so initial window launch and fast folder rendering finish with zero contention
            try? await Task.sleep(nanoseconds: 350_000_000)
            if Task.isCancelled { return }

            let indexDB = VersoIndexDB.shared
            let faceEngine = FaceEmbeddingEngine.shared
            let activeModel = faceEngine.activeModelID

            var allLocalPhotos: [MediaMetadataSummary] = []
            var seenPaths = Set<String>()

            for rule in rulesSnapshot {
                if Task.isCancelled { return }
                let rootURL = URL(fileURLWithPath: rule.folderPath, isDirectory: true).standardizedFileURL
                let candidates: [(path: String, relativeFolder: String)]
                if rule.targetMode == .subfolders || rule.includeNestedSubfolders {
                    candidates = Self.collectMediaPathsRecursively(under: rootURL, rootPath: rootURL.path)
                } else {
                    candidates = Self.collectDirectMediaPaths(in: rootURL.path, relativeFolder: "")
                }

                for cand in candidates {
                    guard seenPaths.insert(cand.path).inserted else { continue }
                    let url = URL(fileURLWithPath: cand.path)
                    if let summary = MediaMetadataInspector.fastSummary(fileURL: url, relativeFolder: cand.relativeFolder),
                       summary.mediaKind == .photo,
                       !summary.isCloudEvicted {
                        allLocalPhotos.append(summary)
                    }
                }
            }

            guard !allLocalPhotos.isEmpty, !Task.isCancelled else { return }

            let paths = allLocalPhotos.map(\.filePath)
            let existingMedia = indexDB.lookupMedia(forPaths: paths)
            let existingFacesAllModels = indexDB.lookupFaces(forPaths: paths)

            let pendingPhotos = allLocalPhotos.filter { photo in
                guard let row = existingMedia[photo.filePath] else { return true }
                if row.fileSize != photo.fileSizeBytes || row.mtimeMs != photo.modifiedAtUnixMs {
                    return true
                }
                if row.dhash == nil || row.sharpnessScore == nil || row.featurePrint.isEmpty {
                    return true
                }
                let storedFaces = existingFacesAllModels[photo.filePath] ?? []
                if !storedFaces.isEmpty && storedFaces.contains(where: { $0.embeddingModel != activeModel }) {
                    return true
                }
                return false
            }

            let totalPhotos = allLocalPhotos.count
            let alreadyDone = totalPhotos - pendingPhotos.count

            guard !pendingPhotos.isEmpty else {
                await MainActor.run { [weak self] in
                    self?.updateAIIndexProgress(
                        AIIndexProgressEventDTO(
                            isIndexing: false,
                            isPaused: false,
                            processedCount: totalPhotos,
                            totalCount: totalPhotos,
                            currentFilename: nil
                        )
                    )
                }
                return
            }

            await MainActor.run { [weak self] in
                self?.updateAIIndexProgress(
                    AIIndexProgressEventDTO(
                        isIndexing: true,
                        isPaused: false,
                        processedCount: alreadyDone,
                        totalCount: totalPhotos,
                        currentFilename: pendingPhotos.first?.filename
                    )
                )
            }

            let maxConcurrency = 2
            var batchBuffer: [(media: IndexedMediaRow, faces: [IndexedFaceRow])] = []
            batchBuffer.reserveCapacity(min(16, pendingPhotos.count))
            var completedCount = alreadyDone

            let indexOnePhoto: @Sendable (MediaMetadataSummary) -> (IndexedMediaRow, [IndexedFaceRow], String)? = { photo in
                if Task.isCancelled { return nil }
                let prevMedia = existingMedia[photo.filePath]
                let prevFaces = existingFacesAllModels[photo.filePath] ?? []
                let sameFile = prevMedia?.fileSize == photo.fileSizeBytes && prevMedia?.mtimeMs == photo.modifiedAtUnixMs
                let hasCurrentFaces = sameFile && prevMedia != nil && (prevFaces.isEmpty || prevFaces.allSatisfy { $0.embeddingModel == activeModel })
                let hasCurrentScan = sameFile
                    && prevMedia?.dhash != nil
                    && prevMedia?.sharpnessScore != nil
                    && !(prevMedia?.featurePrint.isEmpty ?? true)

                let faces: [IndexedFaceRow]
                let rot: Int
                if hasCurrentFaces, let pm = prevMedia {
                    faces = prevFaces
                    rot = pm.suggestedRotationDeg
                } else {
                    let extracted = faceEngine.extractFaces(inFilePath: photo.filePath)
                    faces = extracted.faces
                    rot = extracted.suggestedRotationDeg
                }

                if Task.isCancelled { return nil }

                let mediaRow: IndexedMediaRow
                if hasCurrentScan, let pm = prevMedia {
                    mediaRow = IndexedMediaRow(
                        filePath: pm.filePath,
                        fileSize: pm.fileSize,
                        mtimeMs: pm.mtimeMs,
                        dhash: pm.dhash,
                        suggestedRotationDeg: rot,
                        ocrDateISO: pm.ocrDateISO,
                        ocrDateRaw: pm.ocrDateRaw,
                        ocrText: pm.ocrText,
                        sceneTags: pm.sceneTags,
                        sharpnessScore: pm.sharpnessScore,
                        detectedColorCast: pm.detectedColorCast,
                        featurePrint: pm.featurePrint
                    )
                } else if let scanned = ScanIntelligenceEngine.extractSinglePhotoMediaRow(
                    photo: photo,
                    fallbackRotationDeg: rot
                ) {
                    mediaRow = scanned
                } else {
                    mediaRow = IndexedMediaRow(
                        filePath: photo.filePath,
                        fileSize: photo.fileSizeBytes,
                        mtimeMs: photo.modifiedAtUnixMs,
                        dhash: nil,
                        suggestedRotationDeg: rot,
                        ocrDateISO: nil,
                        ocrDateRaw: nil,
                        ocrText: nil,
                        sceneTags: [],
                        sharpnessScore: nil,
                        detectedColorCast: nil,
                        featurePrint: []
                    )
                }
                return (mediaRow, faces, photo.filename)
            }

            await withTaskGroup(of: (IndexedMediaRow, [IndexedFaceRow], String)?.self) { group in
                var iterator = pendingPhotos.makeIterator()
                var active = 0

                while active < maxConcurrency, let next = iterator.next() {
                    active += 1
                    group.addTask(priority: .utility) {
                        indexOnePhoto(next)
                    }
                }

                while let completed = await group.next() {
                    active -= 1
                    if Task.isCancelled {
                        group.cancelAll()
                        break
                    }
                    if let (mediaRow, faces, filename) = completed {
                        completedCount += 1
                        batchBuffer.append((media: mediaRow, faces: faces))
                        if batchBuffer.count >= 12 {
                            indexDB.upsertPhotoBatch(batchBuffer)
                            batchBuffer.removeAll(keepingCapacity: true)
                            await Task.yield()
                        }
                        if completedCount % 4 == 0 || completedCount == totalPhotos {
                            let snapCount = completedCount
                            await MainActor.run { [weak self] in
                                guard let self, !self.aiIndexPaused else { return }
                                self.updateAIIndexProgress(
                                    AIIndexProgressEventDTO(
                                        isIndexing: snapCount < totalPhotos,
                                        isPaused: false,
                                        processedCount: snapCount,
                                        totalCount: totalPhotos,
                                        currentFilename: snapCount < totalPhotos ? filename : nil
                                    )
                                )
                            }
                        }
                    }
                    if !Task.isCancelled, let next = iterator.next() {
                        active += 1
                        group.addTask(priority: .utility) {
                            indexOnePhoto(next)
                        }
                    }
                }
            }

            if !batchBuffer.isEmpty && !Task.isCancelled {
                indexDB.upsertPhotoBatch(batchBuffer)
            }
            if !Task.isCancelled {
                let finalDone = completedCount
                await MainActor.run { [weak self] in
                    guard let self, !self.aiIndexPaused else { return }
                    self.updateAIIndexProgress(
                        AIIndexProgressEventDTO(
                            isIndexing: false,
                            isPaused: false,
                            processedCount: finalDone,
                            totalCount: totalPhotos,
                            currentFilename: nil
                        )
                    )
                }
            }
        }
    }

    func suggestFaces(ruleID: String, relativeSubfolderPath: String?) async -> [FaceSuggestion] {
        let analysis = await analyzeFolderPeople(
            ruleID: ruleID,
            relativeSubfolderPath: relativeSubfolderPath,
            forceIndex: false
        )
        return analysis.knownSuggestions
    }

    func analyzeFolderPeople(
        ruleID: String,
        relativeSubfolderPath: String?,
        forceIndex: Bool = false
    ) async -> PeopleAnalysisDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let rule = state.rules.first(where: { $0.id == uuid }) else {
            return await FaceClusterer.analyze(items: [], indexMissing: false)
        }
        let rootURL = URL(fileURLWithPath: rule.folderPath, isDirectory: true).standardizedFileURL
        let targetDirURL: URL
        if let rel = relativeSubfolderPath, !rel.isEmpty {
            targetDirURL = rootURL.appendingPathComponent(rel, isDirectory: true).standardizedFileURL
        } else {
            targetDirURL = rootURL
        }
        let hasSubfolderScope = (relativeSubfolderPath?.isEmpty == false)

        return await Task.detached(priority: .userInitiated) {
            let targetCandidates = Self.collectMediaPathsRecursively(under: targetDirURL, rootPath: rootURL.path)
            let targetItems: [MediaMetadataSummary] = targetCandidates.compactMap { cand in
                MediaMetadataInspector.fastSummary(
                    fileURL: URL(fileURLWithPath: cand.path),
                    relativeFolder: cand.relativeFolder
                )
            }

            var galleryItems: [MediaMetadataSummary] = []
            if hasSubfolderScope {
                let rootCandidates = Self.collectMediaPathsRecursively(under: rootURL, rootPath: rootURL.path)
                galleryItems = rootCandidates.compactMap { cand in
                    MediaMetadataInspector.fastSummary(
                        fileURL: URL(fileURLWithPath: cand.path),
                        relativeFolder: cand.relativeFolder
                    )
                }
            }

            return await FaceClusterer.analyze(
                items: targetItems,
                galleryItems: galleryItems,
                indexMissing: forceIndex
            )
        }.value
    }

    func dismissAISuggestions(keys: [String], kind: String) -> Int {
        VersoIndexDB.shared.addDismissedKeys(keys, kind: kind)
    }

    func getAIIndexStats() -> VersoIndexStatsDTO {
        VersoIndexDB.shared.stats(activeFaceModel: FaceEmbeddingEngine.shared.activeModelID)
    }

    func clearAIIndex() -> VersoIndexStatsDTO {
        VersoIndexDB.shared.clearAll()
        return VersoIndexDB.shared.stats(activeFaceModel: FaceEmbeddingEngine.shared.activeModelID)
    }

    func analyzeFolderScans(
        ruleID: String,
        relativeSubfolderPath: String?,
        forceIndex: Bool = false
    ) async -> FolderScanAnalysisDTO {
        guard let uuid = UUID(uuidString: ruleID),
              let rule = state.rules.first(where: { $0.id == uuid }) else {
            return FolderScanAnalysisDTO(insights: [:], duplicateGroups: [])
        }
        let rootURL = URL(fileURLWithPath: rule.folderPath, isDirectory: true).standardizedFileURL
        let targetDirURL: URL
        if let rel = relativeSubfolderPath, !rel.isEmpty {
            targetDirURL = rootURL.appendingPathComponent(rel, isDirectory: true).standardizedFileURL
        } else {
            targetDirURL = rootURL
        }

        return await Task.detached(priority: .userInitiated) {
            let candidates = Self.collectMediaPathsRecursively(under: targetDirURL, rootPath: rootURL.path)
            let items: [MediaMetadataSummary] = candidates.compactMap { cand in
                MediaMetadataInspector.fastSummary(
                    fileURL: URL(fileURLWithPath: cand.path),
                    relativeFolder: cand.relativeFolder
                )
            }
            return await ScanIntelligenceEngine.analyzeFolder(items: items, indexMissing: forceIndex)
        }.value
    }

    func findVisuallySimilarPhotos(
        ruleID: String,
        anchorFilePath: String,
        relativeSubfolderPath: String?,
        maxResults: Int = 24,
        minSimilarityPct: Int = 74
    ) async -> SimilarPhotosResultDTO {
        guard !anchorFilePath.isEmpty,
              let uuid = UUID(uuidString: ruleID),
              let rule = state.rules.first(where: { $0.id == uuid }) else {
            return SimilarPhotosResultDTO(anchorFilePath: anchorFilePath, matches: [])
        }
        let rootURL = URL(fileURLWithPath: rule.folderPath, isDirectory: true).standardizedFileURL
        let targetDirURL: URL
        if let rel = relativeSubfolderPath, !rel.isEmpty {
            targetDirURL = rootURL.appendingPathComponent(rel, isDirectory: true).standardizedFileURL
        } else {
            targetDirURL = rootURL
        }

        return await Task.detached(priority: .userInitiated) {
            let candidates = Self.collectMediaPathsRecursively(under: targetDirURL, rootPath: rootURL.path)
            let items: [MediaMetadataSummary] = candidates.compactMap { cand in
                MediaMetadataInspector.fastSummary(
                    fileURL: URL(fileURLWithPath: cand.path),
                    relativeFolder: cand.relativeFolder
                )
            }
            return ScanIntelligenceEngine.findVisuallySimilar(
                anchorFilePath: anchorFilePath,
                items: items,
                maxResults: maxResults,
                minSimilarityPct: minSimilarityPct
            )
        }.value
    }

    func rotateMediaLossless(filePaths: [String], degreesClockwise: Int) async -> ApplyMetadataBatchResultDTO {
        let cleanPaths = filePaths.filter { !$0.isEmpty }
        if state.masterFilesLocked {
            let msg = masterLockErrorMessage()
            lastError = msg
            broadcastSnapshot()
            return ApplyMetadataBatchResultDTO(
                updatedCount: 0,
                failedCount: cleanPaths.count,
                firstError: msg,
                canUndoMetadata: !lastMetadataUndoBatch.isEmpty
            )
        }
        guard !cleanPaths.isEmpty else {
            return ApplyMetadataBatchResultDTO(
                updatedCount: 0,
                failedCount: 0,
                firstError: nil,
                canUndoMetadata: !lastMetadataUndoBatch.isEmpty
            )
        }

        let affectedDirs = Set(cleanPaths.map {
            URL(fileURLWithPath: $0).deletingLastPathComponent().standardizedFileURL.path
        })
        inFlightDirectories.formUnion(affectedDirs)
        defer {
            let suppressUntil = Date().addingTimeInterval(2.5)
            for dir in affectedDirs {
                inFlightDirectories.remove(dir)
                suppressedMetadataDirectories[dir] = suppressUntil
            }
        }

        let (updated, failed, firstErr, refreshed) = await Task.detached(priority: .userInitiated) {
            () -> (Int, Int, String?, [MediaMetadataSummary]) in
            var ok = 0
            var fail = 0
            var errMsg: String?
            var out: [MediaMetadataSummary] = []

            for path in cleanPaths {
                do {
                    _ = try MediaMetadataWriter.rotateLossless(filePath: path, degreesClockwise: degreesClockwise)
                    ok += 1
                    VersoIndexDB.shared.clearSuggestedRotation(forPaths: [path])
                    if let after = MediaMetadataInspector.inspect(filePath: path, allowCloudDownload: true) {
                        out.append(after)
                    }
                } catch {
                    fail += 1
                    if errMsg == nil {
                        errMsg = error.localizedDescription
                    }
                }
            }
            return (ok, fail, errMsg, out)
        }.value

        if let firstErr {
            lastError = firstErr
            broadcastSnapshot()
        }

        return ApplyMetadataBatchResultDTO(
            updatedCount: updated,
            failedCount: failed,
            firstError: firstErr,
            canUndoMetadata: !lastMetadataUndoBatch.isEmpty,
            updatedItems: refreshed
        )
    }

    func splitFlatbedScan(filePath: String) async throws -> SplitFlatbedScanResultDTO {
        let dir = URL(fileURLWithPath: filePath).deletingLastPathComponent().standardizedFileURL.path
        inFlightDirectories.insert(dir)
        defer {
            inFlightDirectories.remove(dir)
            suppressedMetadataDirectories[dir] = Date().addingTimeInterval(2.5)
        }
        return try await Task.detached(priority: .userInitiated) {
            try ScanRestorationEngine.splitFlatbedScan(filePath: filePath)
        }.value
    }

    func previewPhotoRestoration(filePath: String, strength: Double) async throws -> PhotoRestorationPreviewDTO {
        try await Task.detached(priority: .userInitiated) {
            try ScanRestorationEngine.previewRestoration(filePath: filePath, strength: strength)
        }.value
    }

    func saveRestoredPhotoCopy(filePath: String, strength: Double) async throws -> SaveRestoredCopyResultDTO {
        let dir = URL(fileURLWithPath: filePath).deletingLastPathComponent().standardizedFileURL.path
        inFlightDirectories.insert(dir)
        defer {
            inFlightDirectories.remove(dir)
            suppressedMetadataDirectories[dir] = Date().addingTimeInterval(2.5)
        }
        return try await Task.detached(priority: .userInitiated) {
            try ScanRestorationEngine.saveRestoredCopy(filePath: filePath, strength: strength)
        }.value
    }

    func exportSouvenirBookPdf(_ payload: SouvenirBookPayloadDTO) async throws -> SouvenirBookResultDTO {
        let destURL: URL
        if let explicit = payload.outputPath, !explicit.isEmpty {
            destURL = URL(fileURLWithPath: explicit)
        } else {
            let panel = NSSavePanel()
            panel.allowedContentTypes = [.pdf]
            let safeName = payload.title
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .replacingOccurrences(of: "/", with: "-")
            panel.nameFieldStringValue = "\(safeName.isEmpty ? "Album-Verso" : safeName).pdf"
            panel.canCreateDirectories = true
            panel.prompt = state.uiLanguage == "en" ? "Export PDF" : "Exporter PDF"
            NSApp.activate(ignoringOtherApps: true)
            guard panel.runModal() == .OK, let picked = panel.url else {
                return SouvenirBookResultDTO(
                    outputPath: nil,
                    pageCount: 0,
                    photoCount: 0,
                    cancelled: true
                )
            }
            destURL = picked
        }

        return try await Task.detached(priority: .userInitiated) {
            try SouvenirBookExporter.exportPDF(payload: payload, destinationURL: destURL)
        }.value
    }

    func exportArchivalInventory(
        ruleID: String?,
        relativeSubfolderPath: String?,
        outputDirectory: String?
    ) async throws -> ArchivalInventoryResultDTO {
        let destDirURL: URL
        if let explicit = outputDirectory, !explicit.isEmpty {
            destDirURL = URL(fileURLWithPath: explicit, isDirectory: true)
        } else {
            let panel = NSOpenPanel()
            panel.canChooseFiles = false
            panel.canChooseDirectories = true
            panel.canCreateDirectories = true
            panel.allowsMultipleSelection = false
            panel.prompt = state.uiLanguage == "en" ? "Export Inventory" : "Exporter l'inventaire"
            NSApp.activate(ignoringOtherApps: true)
            guard panel.runModal() == .OK, let picked = panel.url else {
                return ArchivalInventoryResultDTO(
                    csvPath: nil,
                    jsonPath: nil,
                    photoCount: 0,
                    cancelled: true
                )
            }
            destDirURL = picked
        }

        let targetRules: [FolderRule]
        if let rid = ruleID, !rid.isEmpty, let uuid = UUID(uuidString: rid) {
            targetRules = state.rules.filter { $0.id == uuid }
        } else {
            targetRules = state.rules
        }
        let relClean = relativeSubfolderPath?.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))

        return try await Task.detached(priority: .userInitiated) {
            var allCandidates: [(path: String, relativeFolder: String)] = []
            var seen = Set<String>()

            for rule in targetRules {
                let rootURL = URL(fileURLWithPath: rule.folderPath, isDirectory: true).standardizedFileURL
                let targetURL: URL
                if let rel = relClean, !rel.isEmpty {
                    targetURL = rootURL.appendingPathComponent(rel, isDirectory: true)
                } else {
                    targetURL = rootURL
                }
                let found = Self.collectMediaPathsRecursively(under: targetURL, rootPath: rootURL.path)
                for item in found {
                    if seen.insert(item.path).inserted {
                        allCandidates.append(item)
                    }
                }
            }

            let items = await Self.inspectMediaConcurrently(allCandidates, maxConcurrency: 6)
            return try ArchivalInventoryExporter.export(items: items, toDirectory: destDirURL)
        }.value
    }

    @MainActor
    func exportPhotosNormalized(_ request: PhotoExportRequestDTO) async -> PhotoExportResultDTO {
        let cleanPaths = request.filePaths.filter { !$0.isEmpty }
        guard !cleanPaths.isEmpty else {
            return PhotoExportResultDTO(
                exportedCount: 0,
                failedCount: 0,
                destinationDirectory: nil,
                firstError: nil
            )
        }

        let targetDirURL: URL
        if let explicitDir = request.destinationDirectory?.trimmingCharacters(in: .whitespacesAndNewlines),
           !explicitDir.isEmpty {
            targetDirURL = URL(fileURLWithPath: explicitDir, isDirectory: true).standardizedFileURL
        } else {
            let panel = NSOpenPanel()
            panel.canChooseFiles = false
            panel.canChooseDirectories = true
            panel.canCreateDirectories = true
            panel.allowsMultipleSelection = false
            panel.prompt = state.uiLanguage == "en" ? "Export Here" : "Exporter ici"
            panel.message = state.uiLanguage == "en"
                ? "Choose a destination folder for exported share-ready photos (master originals stay untouched)."
                : "Choisis le dossier où exporter les copies prêtes à partager (tes fichiers maîtres restent intacts)."
            NSApp.activate(ignoringOtherApps: true)
            guard panel.runModal() == .OK, let chosen = panel.url else {
                return PhotoExportResultDTO(
                    exportedCount: 0,
                    failedCount: 0,
                    destinationDirectory: nil,
                    firstError: nil
                )
            }
            targetDirURL = chosen.standardizedFileURL
        }

        let fmt = request.format
        let maxDim = request.maxDimensionPx
        let alignDates = request.alignFilesystemDates

        return await Task.detached(priority: .userInitiated) {
            PhotoExportEngine.exportBatch(
                filePaths: cleanPaths,
                toDirectory: targetDirURL,
                format: fmt,
                maxDimensionPx: maxDim,
                alignFilesystemDates: alignDates
            )
        }.value
    }

    /// Merges approved face suggestions into each photo's existing XMP face regions and IPTC/XMP keywords with Undo capture.
    func approveFaceSuggestions(_ payload: ApproveFaceSuggestionsPayloadDTO) async -> ApplyMetadataBatchResultDTO {
        guard !payload.approvals.isEmpty else {
            return ApplyMetadataBatchResultDTO(
                updatedCount: 0,
                failedCount: 0,
                firstError: nil,
                canUndoMetadata: !lastMetadataUndoBatch.isEmpty
            )
        }

        // Group approvals by filePath so each photo is written atomically once.
        var grouped: [String: [FaceRegion]] = [:]
        for item in payload.approvals {
            grouped[item.filePath, default: []].append(item.faceRegion)
        }

        let affectedDirs = Set(grouped.keys.map {
            URL(fileURLWithPath: $0).deletingLastPathComponent().standardizedFileURL.path
        })
        inFlightDirectories.formUnion(affectedDirs)
        defer {
            let suppressUntil = Date().addingTimeInterval(2.5)
            for dir in affectedDirs {
                inFlightDirectories.remove(dir)
                suppressedMetadataDirectories[dir] = suppressUntil
            }
        }

        let groupedCopy = grouped
        let (updated, failed, firstErr, undoItems, refreshedItems) = await Task.detached(priority: .userInitiated) {
            () -> (Int, Int, String?, [(filePath: String, previousPatch: MediaMetadataPatch)], [MediaMetadataSummary]) in
            var okCount = 0
            var failCount = 0
            var errText: String?
            var backups: [(filePath: String, previousPatch: MediaMetadataPatch)] = []
            var refreshed: [MediaMetadataSummary] = []

            for (path, newFaces) in groupedCopy {
                let before = MediaMetadataInspector.inspect(filePath: path, allowCloudDownload: true)
                let prevPatch = MediaMetadataPatch(
                    exifDateString: before?.captureDateRaw ?? "",
                    iptcDateString: nil,
                    gps: before?.gps,
                    city: before?.city ?? "",
                    state: before?.state ?? "",
                    country: before?.country ?? "",
                    sublocation: before?.sublocation ?? "",
                    caption: before?.caption ?? "",
                    people: before?.people ?? [],
                    faceRegions: before?.faceRegions ?? []
                )

                var mergedFaces = before?.faceRegions ?? []
                for incoming in newFaces {
                    if let existingIdx = mergedFaces.firstIndex(where: { existing in
                        FaceDetector.regionsOverlap(existing, incoming)
                    }) {
                        mergedFaces[existingIdx].name = incoming.name
                    } else {
                        mergedFaces.append(incoming)
                    }
                }

                var mergedPeople = before?.people ?? []
                for face in mergedFaces {
                    let clean = face.name.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !clean.isEmpty, !mergedPeople.contains(where: { $0.caseInsensitiveCompare(clean) == .orderedSame }) {
                        mergedPeople.append(clean)
                    }
                }

                let patch = MediaMetadataPatch(
                    people: mergedPeople,
                    faceRegions: mergedFaces
                )

                do {
                    try MediaMetadataWriter.apply(patch, toFilePath: path)
                    okCount += 1
                    backups.append((path, prevPatch))
                    if let after = MediaMetadataInspector.inspect(filePath: path, allowCloudDownload: true) {
                        refreshed.append(after)
                    }
                } catch {
                    failCount += 1
                    if errText == nil {
                        errText = error.localizedDescription
                    }
                }
            }
            return (okCount, failCount, errText, backups, refreshed)
        }.value

        if !undoItems.isEmpty {
            lastMetadataUndoBatch = undoItems
        }
        if let firstErr {
            lastError = firstErr
            broadcastSnapshot()
        }

        return ApplyMetadataBatchResultDTO(
            updatedCount: updated,
            failedCount: failed,
            firstError: firstErr,
            canUndoMetadata: !lastMetadataUndoBatch.isEmpty,
            updatedItems: refreshedItems
        )
    }
}
