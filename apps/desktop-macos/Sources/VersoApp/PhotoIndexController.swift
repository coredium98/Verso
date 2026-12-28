import Foundation
import os
import VersoCore
import VersoMetadata

/// Keeps the photo index up to date in the background and answers what it knows.
@MainActor
final class PhotoIndexController {
    private nonisolated static let log = Logger(subsystem: "io.github.coredium98.Verso", category: "photo-index")

    private let core: SharedCore
    private let rules: () -> [FolderRule]
    private var task: Task<Void, Never>?
    private var observers: [UUID: (AIIndexProgressEventDTO) -> Void] = [:]
    private(set) var progress = AIIndexProgressEventDTO(
        isIndexing: false,
        isPaused: false,
        processedCount: 0,
        totalCount: 0,
        currentFilename: nil
    )

    init(core: SharedCore, rules: @escaping () -> [FolderRule]) {
        self.core = core
        self.rules = rules
    }

    // MARK: - Background analysis

    /// Analyzes new and changed photos, so that opening a folder never has to.
    func start() {
        let folders = rules().filter(\.isEnabled)
        guard !progress.isPaused, !folders.isEmpty else { return }

        let previous = task
        previous?.cancel()
        task = Task.detached(priority: .utility) { [weak self, core] in
            // Two passes at once would analyze the same photos.
            await previous?.value
            // The first window comes first.
            try? await Task.sleep(for: .milliseconds(350))
            guard !Task.isCancelled else { return }
            do {
                let photos = try Self.photos(in: folders, core: core)
                guard !Task.isCancelled else { return }
                try await PhotoIndexer(core: core).run(photos) { [weak self] in await self?.show($0) }
            } catch {
                Self.log.error("Photo analysis stopped: \(error.localizedDescription, privacy: .private)")
            }
            guard !Task.isCancelled else { return }
            await self?.finish()
        }
    }

    func stop() {
        task?.cancel()
    }

    func setPaused(_ paused: Bool) -> AIIndexProgressEventDTO {
        progress.isPaused = paused
        if paused {
            stop()
            progress.isIndexing = false
            progress.currentFilename = nil
        }
        notifyObservers()
        if !paused {
            start()
        }
        return progress
    }

    func addObserver(_ handler: @escaping (AIIndexProgressEventDTO) -> Void) -> UUID {
        let token = UUID()
        observers[token] = handler
        return token
    }

    func removeObserver(_ token: UUID) {
        observers.removeValue(forKey: token)
    }

    private func show(_ update: PhotoIndexer.Progress) {
        guard !progress.isPaused else { return }
        progress.isIndexing = update.processedCount < update.totalCount
        progress.processedCount = update.processedCount
        progress.totalCount = update.totalCount
        progress.currentFilename = progress.isIndexing ? update.filename : nil
        notifyObservers()
    }

    private func finish() {
        guard progress.isIndexing else { return }
        progress.isIndexing = false
        progress.currentFilename = nil
        notifyObservers()
    }

    private func notifyObservers() {
        for observer in observers.values {
            observer(progress)
        }
    }

    /// Photos of every folder, once each. Also forgets those that are gone.
    private nonisolated static func photos(
        in folders: [FolderRule],
        core: SharedCore
    ) throws -> [MediaMetadataSummary] {
        var seen = Set<String>()
        var photos: [MediaMetadataSummary] = []
        for folder in folders {
            let root = URL(fileURLWithPath: folder.folderPath, isDirectory: true).standardizedFileURL
            let isRecursive = folder.targetMode == .subfolders || folder.includeNestedSubfolders
            let files = isRecursive
                ? DaemonController.collectMediaPathsRecursively(under: root, rootPath: root.path)
                : DaemonController.collectDirectMediaPaths(in: root.path, relativeFolder: "")
            if isRecursive {
                try core.forgetMissingPhotos(in: root.path, existing: files.map(\.path))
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
        let folder = Scope(ruleID: ruleID, subfolder: subfolder, rules: rules())
        // People named anywhere in the watched folder are recognized in its subfolders.
        let wholeRule = subfolder?.isEmpty == false
            ? Scope(ruleID: ruleID, subfolder: nil, rules: rules())
            : nil
        return try await inBackground { core in
            let photos = folder?.photos() ?? []
            if analyzeFirst {
                try await PhotoIndexer(core: core).run(photos)
            }
            return try core.analyzePeople(
                in: photos,
                gallery: wholeRule?.photos() ?? [],
                model: PhotoIndexer.model
            )
        }
    }

    func analyzeScans(ruleID: String, subfolder: String?, analyzeFirst: Bool) async throws -> CoreJSON {
        let folder = Scope(ruleID: ruleID, subfolder: subfolder, rules: rules())
        return try await inBackground { core in
            let photos = folder?.photos() ?? []
            if analyzeFirst {
                try await PhotoIndexer(core: core).run(photos)
            }
            return try core.analyzeScans(photos)
        }
    }

    func findSimilarPhotos(
        to anchor: String,
        ruleID: String,
        subfolder: String?,
        maxResults: Int,
        minSimilarityPct: Int
    ) async throws -> CoreJSON {
        let folder = Scope(ruleID: ruleID, subfolder: subfolder, rules: rules())
        return try await inBackground { core in
            let anchorPhoto = MediaMetadataInspector.fastSummary(
                fileURL: URL(fileURLWithPath: anchor),
                relativeFolder: ""
            )
            try await PhotoIndexer(core: core).run(anchorPhoto.map { [$0] } ?? [])
            return try core.findSimilarPhotos(
                to: anchor,
                in: folder?.photos() ?? [],
                maxResults: maxResults,
                minSimilarityPct: minSimilarityPct
            )
        }
    }

    func dismissSuggestions(_ keys: [String]) async throws -> Int {
        try await inBackground { try $0.dismissSuggestions(keys) }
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
        _ work: @escaping @Sendable (SharedCore) async throws -> Value
    ) async throws -> Value {
        let core = self.core
        return try await Task.detached(priority: .userInitiated) { try await work(core) }.value
    }

    /// A watched folder, or one of its subfolders.
    private struct Scope: Sendable {
        let root: URL
        let directory: URL

        init?(ruleID: String, subfolder: String?, rules: [FolderRule]) {
            guard let rule = rules.first(where: { $0.id == UUID(uuidString: ruleID) }) else {
                return nil
            }
            root = URL(fileURLWithPath: rule.folderPath, isDirectory: true).standardizedFileURL
            if let subfolder, !subfolder.isEmpty {
                directory = root.appendingPathComponent(subfolder, isDirectory: true).standardizedFileURL
            } else {
                directory = root
            }
        }

        func photos() -> [MediaMetadataSummary] {
            DaemonController.collectMediaPathsRecursively(under: directory, rootPath: root.path)
                .compactMap { file in
                    MediaMetadataInspector.fastSummary(
                        fileURL: URL(fileURLWithPath: file.path),
                        relativeFolder: file.relativeFolder
                    )
                }
        }
    }
}
