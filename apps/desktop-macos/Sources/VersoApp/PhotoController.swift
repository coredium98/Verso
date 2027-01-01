import Foundation
import VersoMetadata
import VersoSystem

/// Reads the photos of the watched folders, and makes every change inside them.
@MainActor
final class PhotoController {
    /// What is read in the background after a list was shown.
    let batches = Observers<MediaMetadataBatchEventDTO>()
    /// The photos after each change made inside them.
    let edits = Observers<[MediaMetadataSummary]>()
    /// Last known answer of the core, so menus never wait for a running edit.
    private(set) var canUndo: Bool

    private static let batchSize = 24

    private let core: SharedCore
    private let folders: WatchedFolders
    private var reading: Task<Void, Never>?

    init(core: SharedCore, folders: WatchedFolders) {
        self.core = core
        self.folders = folders
        canUndo = core.canUndoMetadata
    }

    func stop() {
        reading?.cancel()
        reading = nil
    }

    // MARK: - Reading

    func inspect(_ path: String) async -> MediaMetadataSummary? {
        await MetadataReader(core: core).read([(path, "")]).first
    }

    /// Lists the photos and videos of an album, of a watched folder or of one of its subfolders.
    ///
    /// With `fastOnly`, answers at once with what is already known, never downloads a photo from
    /// iCloud, and sends the rest in batches.
    func list(
        ruleID: String,
        subfolder: String?,
        recursive: Bool,
        fastOnly: Bool
    ) async -> [MediaMetadataSummary] {
        let reader = MetadataReader(core: core)
        let findFiles = { @Sendable [core] in
            (try? core.listMedia(ruleID: ruleID, subfolder: subfolder, recursive: recursive)) ?? []
        }

        guard fastOnly else {
            return await Task.detached(priority: .userInitiated) {
                await reader.read(findFiles())
            }.value
        }
        reading?.cancel()
        let items = await Task.detached(priority: .userInitiated) {
            reader.known(findFiles())
        }.value
        let unread = items.filter { !$0.metadataLoaded }.map { ($0.filePath, $0.relativeFolder) }
        if !unread.isEmpty {
            readInBackground(unread, ruleID: ruleID)
        }
        return items
    }

    private func readInBackground(_ files: [(path: String, relativeFolder: String)], ruleID: String) {
        let reader = MetadataReader(core: core)
        reading = Task { [weak self] in
            for start in stride(from: 0, to: files.count, by: Self.batchSize) {
                let end = min(start + Self.batchSize, files.count)
                let batch = Array(files[start..<end])
                let items = await Task.detached(priority: .utility) {
                    await reader.read(batch, maxConcurrency: 6)
                }.value
                guard !Task.isCancelled, let self else { return }
                batches.send(
                    MediaMetadataBatchEventDTO(ruleID: ruleID, items: items, isComplete: end == files.count)
                )
            }
        }
    }

    func detectFaces(in path: String) async -> [FaceRegion] {
        await BlockingWork.run { FaceDetector.detectFaces(inFilePath: path) }
    }

    // MARK: - Changes

    /// Applies one metadata patch to every selected photo.
    func apply(_ payload: ApplyMetadataBatchPayloadDTO) async -> ApplyMetadataBatchResultDTO {
        await apply(
            payload.filePaths.map { SharedCore.MetadataEdit(path: $0, patch: payload.patch) },
            undoGroup: payload.undoGroupID
        )
    }

    /// Adds the approved faces to the ones already stored in each photo.
    func approveFaces(_ payload: ApproveFaceSuggestionsPayloadDTO) async -> ApplyMetadataBatchResultDTO {
        let approvals = Dictionary(grouping: payload.approvals, by: \.filePath)
        let edits = approvals.map { path, items in
            SharedCore.MetadataEdit(
                path: path,
                patch: MediaMetadataPatch(addedFaceRegions: items.map(\.faceRegion))
            )
        }
        return await apply(edits, undoGroup: payload.undoGroupID)
    }

    func rotate(_ paths: [String], degreesClockwise: Int, undoGroup: String?) async -> ApplyMetadataBatchResultDTO {
        let paths = paths.filter { !$0.isEmpty }
        let group = undoGroup ?? UUID().uuidString
        return await edit(count: paths.count) { core in
            try core.rotatePhotos(paths, degreesClockwise: degreesClockwise, undoGroup: group)
        }
    }

    /// Reverts the latest metadata action, rotations and approved faces included.
    func undo() async -> ApplyMetadataBatchResultDTO {
        await edit(count: 0) { try $0.undoMetadata() }
    }

    func redo() async -> ApplyMetadataBatchResultDTO {
        await edit(count: 0) { try $0.redoMetadata() }
    }

    private func apply(
        _ edits: [SharedCore.MetadataEdit],
        undoGroup: String?
    ) async -> ApplyMetadataBatchResultDTO {
        let group = undoGroup ?? UUID().uuidString
        return await edit(count: edits.count) { try $0.applyMetadata(edits, undoGroup: group) }
    }

    /// Single path for every change made inside photos. The core refuses it when the person
    /// protected the original files. The changed photos are then read again.
    private func edit(
        count: Int,
        operation: @escaping @Sendable (SharedCore) throws -> [SharedCore.FileOutcome]
    ) async -> ApplyMetadataBatchResultDTO {
        let result: ApplyMetadataBatchResultDTO
        do {
            result = try await core.inBackground { core in
                let outcomes = try operation(core)
                let edited = outcomes.filter { $0.error == nil }.map(\.path)
                let failure = outcomes.first { $0.error != nil }
                return ApplyMetadataBatchResultDTO(
                    updatedCount: edited.count,
                    failedCount: outcomes.count - edited.count,
                    firstError: failure.map {
                        "\(URL(fileURLWithPath: $0.path).lastPathComponent): \($0.error?.detail ?? "")"
                    },
                    firstErrorCode: failure?.error?.code,
                    canUndoMetadata: core.canUndoMetadata,
                    updatedItems: MetadataReader(core: core).readAgain(edited)
                )
            }
        } catch {
            result = ApplyMetadataBatchResultDTO(
                updatedCount: 0,
                failedCount: count,
                firstError: error.localizedDescription,
                canUndoMetadata: (try? await core.inBackground { $0.canUndoMetadata }) ?? false
            )
            folders.pushSnapshot()
        }
        canUndo = result.canUndoMetadata
        if !result.updatedItems.isEmpty { edits.send(result.updatedItems) }
        return result
    }

    // MARK: - Scans

    func splitScan(_ path: String) async throws -> SplitFlatbedScanResultDTO {
        try await BlockingWork.run {
            try ScanRestorationEngine.splitFlatbedScan(filePath: path)
        }
    }

    /// The mouse waits for the answer: it only takes a little arithmetic.
    func frameCrop(_ request: CropFrame.Request) -> CropFrame? { try? core.call("frameCrop", request) }

    /// Returns where the copy is.
    func saveCroppedCopy(of path: String, degrees: Double, area: CropFrame.Area) async throws -> String {
        struct Request: Encodable, Sendable {
            let filePath: String
            let degrees: Double
            let area: CropFrame.Area
        }
        struct Copy: Decodable, Sendable {
            let outputPath: String
        }
        let request = Request(filePath: path, degrees: degrees, area: area)
        let copy: Copy = try await core.inBackground { try $0.call("saveCroppedCopy", request) }
        return copy.outputPath
    }

    func previewRestoration(of path: String, strength: Double) async throws -> RestorationPreview {
        try await Task.detached(priority: .userInitiated) {
            try ScanRestorationEngine.preview(filePath: path, strength: strength)
        }.value
    }

    func saveRestoredCopy(of path: String, strength: Double) async throws -> SaveRestoredCopyResultDTO {
        try await Task.detached(priority: .userInitiated) { [core] in
            try ScanRestorationEngine.saveRestoredCopy(filePath: path, strength: strength, core: core)
        }.value
    }
}
