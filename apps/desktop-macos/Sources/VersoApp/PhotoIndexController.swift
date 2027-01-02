import AppKit
import os
import VersoMetadata
import VersoSystem

/// Keeps the photo index up to date in the background and answers what it knows.
@MainActor
final class PhotoIndexController {
    private nonisolated static let log = Logger(subsystem: "io.github.coredium98.Verso", category: "photo-index")

    private static let restAfterUse = Duration.seconds(1)
    /// The screens count everything again after this long, and once more at the end.
    private static let pauseBetweenDiscoveries = Duration.seconds(20)
    private static let restToSaveEnergy = Duration.seconds(2)
    /// Files often arrive one after the other.
    private static let pauseBeforeNewPhotos = Duration.seconds(2)

    private let core: SharedCore
    private let folders: () -> [WatchedFolders.Folder]
    private var task: Task<Void, Never>?
    /// The last click, key or scroll in Verso.
    private var lastUse: ContinuousClock.Instant?
    private var useMonitor: Any?
    private var power = PowerState.current
    private var powerWatcher: PowerWatcher?
    /// The person wants the analysis on battery too, until the Mac is plugged in again.
    private var usesBattery = false
    private var changedPaths: Set<String> = []
    private var lookingForPhotos: Task<Void, Never>?
    private var lastDiscovery = ContinuousClock.now
    private var hasDiscoveries = false
    let progressChanges = Observers<AIIndexProgressEventDTO>()
    /// Photos were analyzed: there is more to propose.
    let discoveries = Observers<Void>()
    /// An answer on one screen is not asked about again on the others.
    let dismissals = Observers<Void>()
    private(set) var progress = AIIndexProgressEventDTO(
        isIndexing: false,
        isPaused: false,
        processedCount: 0,
        totalCount: 0,
        currentFilename: nil
    )

    init(core: SharedCore, folders: @escaping () -> [WatchedFolders.Folder]) {
        self.core = core
        self.folders = folders
        useMonitor = NSEvent.addLocalMonitorForEvents(
            matching: [.keyDown, .leftMouseDown, .rightMouseDown, .scrollWheel, .magnify, .swipe]
        ) { [weak self] event in
            self?.noteUse()
            return event
        }
        powerWatcher = PowerWatcher { [weak self] in self?.follow($0) }
    }

    /// The person is using Verso: the analysis leaves the Mac to them for a moment.
    func noteUse() { lastUse = .now }

    private func rest() async {
        while let lastUse, !Task.isCancelled, .now - lastUse < Self.restAfterUse {
            try? await Task.sleep(for: .milliseconds(200))
        }
        if power.savesEnergy { try? await Task.sleep(for: Self.restToSaveEnergy) }
        waitIfNeeded()
    }

    // MARK: - Energy

    /// The analysis of a large library takes hours of battery: like in Apple Photos, it waits for the power.
    func follow(_ power: PowerState) {
        self.power = power
        if !power.isOnBattery { usesBattery = false }
        if progress.waitsFor == nil {
            waitIfNeeded()
        } else if power.wait(usesBattery: usesBattery) != progress.waitsFor {
            progress.waitsFor = nil
            progressChanges.send(progress)
            start()
        }
    }

    /// Does not wait for the power this time.
    func useBattery() {
        usesBattery = true
        follow(power)
    }

    /// What is being looked at is finished. Nothing is left running.
    private func waitIfNeeded() {
        guard progress.isIndexing, let wait = power.wait(usesBattery: usesBattery) else { return }
        task?.cancel()
        progress.isIndexing = false
        progress.currentFilename = nil
        progress.waitsFor = wait
        progressChanges.send(progress)
        discover(isLast: true)
    }

    // MARK: - New photos

    /// These files changed. Only a photo that was never seen like this starts an analysis.
    func look(at paths: [String]) {
        changedPaths.formUnion(paths)
        lookingForPhotos?.cancel()
        lookingForPhotos = Task { [weak self] in
            try? await Task.sleep(for: Self.pauseBeforeNewPhotos)
            guard !Task.isCancelled, let self else { return }
            let paths = changedPaths
            changedPaths = []
            let hasNew = try? await inBackground(priority: .utility) { core in
                var isFolder = ObjCBool(false)
                // A folder that was moved here says nothing about its photos.
                if paths.contains(where: { FileManager.default.fileExists(atPath: $0, isDirectory: &isFolder) && isFolder.boolValue }) {
                    return true
                }
                let photos = paths.compactMap {
                    MediaMetadataInspector.fastSummary(fileURL: URL(fileURLWithPath: $0), relativeFolder: "")
                }
                let stamps = photos.filter { $0.mediaKind == .photo && !$0.isCloudEvicted }.map(PhotoStamp.init)
                return try !stamps.isEmpty && !core.outdatedPhotos(stamps, model: PhotoIndexer.model).isEmpty
            }
            if hasNew == true { start() }
        }
    }

    // MARK: - Background analysis

    /// Analyzes new and changed photos, so that opening a folder never has to.
    func start() {
        let folders = self.folders()
        guard !progress.isPaused, progress.waitsFor == nil, !folders.isEmpty else { return }

        let previous = task
        previous?.cancel()
        task = Task.detached(priority: .utility) { [weak self, core] in
            // Two passes at once would analyze the same photos.
            await previous?.value
            // The first window comes first.
            try? await Task.sleep(for: .milliseconds(350))
            guard !Task.isCancelled else { return }
            do {
                let photos = try Self.photos(in: folders, core: core, forgetsMissing: true)
                guard !Task.isCancelled else { return }
                try await PhotoIndexer(core: core).run(photos) { [weak self] in
                    await self?.rest()
                } onProgress: { [weak self] in
                    await self?.show($0)
                }
            } catch {
                Self.log.error("Photo analysis stopped: \(error.localizedDescription, privacy: .private)")
            }
            guard !Task.isCancelled else { return }
            await self?.finish()
        }
    }

    func stop() {
        task?.cancel()
        useMonitor.map(NSEvent.removeMonitor)
        useMonitor = nil
        lookingForPhotos?.cancel()
        powerWatcher?.stop()
        powerWatcher = nil
    }

    func setPaused(_ paused: Bool) -> AIIndexProgressEventDTO {
        progress.isPaused = paused
        progress.waitsFor = nil
        if paused {
            task?.cancel()
            progress.isIndexing = false
            progress.currentFilename = nil
        }
        progressChanges.send(progress)
        if paused {
            discover(isLast: true)
        } else {
            start()
        }
        return progress
    }

    private func show(_ update: PhotoIndexer.Progress) {
        guard !progress.isPaused, progress.waitsFor == nil else { return }
        if progress.isIndexing, update.processedCount > progress.processedCount { hasDiscoveries = true }
        progress.isIndexing = update.processedCount < update.totalCount
        progress.processedCount = update.processedCount
        progress.totalCount = update.totalCount
        progress.currentFilename = progress.isIndexing ? update.filename : nil
        progressChanges.send(progress)
        discover(isLast: false)
    }

    /// Nothing is counted again for a window that nobody can see.
    private func discover(isLast: Bool) {
        let isSeen = { NSApp?.windows.contains { $0.occlusionState.contains(.visible) } == true }
        guard hasDiscoveries,
              isLast || (.now - lastDiscovery > Self.pauseBetweenDiscoveries && isSeen()) else { return }
        hasDiscoveries = false
        lastDiscovery = .now
        discoveries.send(())
    }

    private func finish() {
        discover(isLast: true)
        guard progress.isIndexing else { return }
        progress.isIndexing = false
        progress.currentFilename = nil
        progressChanges.send(progress)
    }

    /// Photos of every folder, once each. `forgetsMissing` also cleans the index.
    private nonisolated static func photos(
        in folders: [WatchedFolders.Folder],
        core: SharedCore,
        forgetsMissing: Bool = false
    ) throws -> [MediaMetadataSummary] {
        var seen = Set<String>()
        var photos: [MediaMetadataSummary] = []
        for folder in folders {
            let isRecursive = folder.targetMode == .subfolders || folder.includeNestedSubfolders
            let files = try core.listMedia(ruleID: folder.id, recursive: isRecursive)
            if isRecursive, forgetsMissing {
                try core.forgetMissingPhotos(in: folder.url.path, existing: files.map(\.path))
            }
            for file in files where seen.insert(file.path).inserted {
                let url = URL(fileURLWithPath: file.path)
                if let photo = MediaMetadataInspector.fastSummary(
                    fileURL: url,
                    relativeFolder: file.relativeFolder
                ) {
                    photos.append(photo)
                }
            }
        }
        return photos
    }

    // MARK: - Answers

    func analyzePeople(ruleID: String, subfolder: String?, analyzeFirst: Bool) async throws -> CoreJSON {
        let folder = Scope(ruleID: ruleID, subfolder: subfolder)
        let everyFolder = folders()
        // Only a click is worth slowing down the rest.
        return try await inBackground(priority: analyzeFirst ? .userInitiated : .utility) { core in
            let photos = try folder.photos(core)
            if analyzeFirst {
                try await PhotoIndexer(core: core).run(photos)
            }
            return try core.analyzePeople(
                in: photos,
                // Someone who was named in another folder is not asked about again.
                gallery: Self.photos(in: everyFolder, core: core),
                model: PhotoIndexer.model
            )
        }
    }

    func findSimilarPhotos(
        to anchor: String,
        ruleID: String,
        subfolder: String?,
        maxResults: Int,
        minSimilarityPct: Int
    ) async throws -> CoreJSON {
        let folder = Scope(ruleID: ruleID, subfolder: subfolder)
        return try await inBackground { core in
            let anchorPhoto = MediaMetadataInspector.fastSummary(
                fileURL: URL(fileURLWithPath: anchor),
                relativeFolder: ""
            )
            try await PhotoIndexer(core: core).run(anchorPhoto.map { [$0] } ?? [])
            return try core.findSimilarPhotos(
                to: anchor,
                in: folder.photos(core),
                maxResults: maxResults,
                minSimilarityPct: minSimilarityPct
            )
        }
    }

    func stats() async throws -> CoreJSON {
        try await inBackground { try $0.indexStats(model: PhotoIndexer.model) }
    }

    /// Deletes everything the analysis found, then starts it again unless it is paused.
    func clear() async throws -> CoreJSON {
        // A photo saved after the deletion would remain.
        task?.cancel()
        await task?.value
        let stats = try await inBackground { core in
            try core.clearIndex()
            return try core.indexStats(model: PhotoIndexer.model)
        }
        start()
        return stats
    }

    private func inBackground<Value: Sendable>(
        priority: TaskPriority = .userInitiated,
        _ work: @escaping @Sendable (SharedCore) async throws -> Value
    ) async throws -> Value {
        let core = self.core
        return try await Task.detached(priority: priority) { try await work(core) }.value
    }

    /// An album, a watched folder, or one of its subfolders.
    private struct Scope: Sendable {
        let ruleID: String
        var subfolder: String?

        func photos(_ core: SharedCore) throws -> [MediaMetadataSummary] {
            try core.listMedia(ruleID: ruleID, subfolder: subfolder)
                .compactMap { file in
                    MediaMetadataInspector.fastSummary(
                        fileURL: URL(fileURLWithPath: file.path),
                        relativeFolder: file.relativeFolder
                    )
                }
        }
    }
}
