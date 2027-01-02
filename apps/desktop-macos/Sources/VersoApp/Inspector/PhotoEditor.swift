import Foundation
import Observation
import VersoMetadata
import VersoSystem

/// A problem that is already written for the person.
struct PlainFailure: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

/// What to write in some photos.
struct PhotoEdit: Equatable {
    let patch: MediaMetadataPatch
    let paths: [String]
}

/// Changes the photos, then says what happened.
@MainActor
@Observable
final class PhotoEditor {
    struct Outcome {
        let updatedCount: Int
        /// Every photo was changed.
        let isComplete: Bool
    }

    private(set) var isBusy = false

    @ObservationIgnored private let photos: PhotoController
    @ObservationIgnored private let text: () -> AppText
    @ObservationIgnored private let tell: (_ notice: String, _ canUndo: Bool) -> Void
    @ObservationIgnored let fail: (any Error) -> Void

    init(
        photos: PhotoController,
        text: @escaping () -> AppText,
        say: @escaping (_ notice: String, _ canUndo: Bool) -> Void,
        fail: @escaping (any Error) -> Void
    ) {
        self.photos = photos
        self.text = text
        tell = say
        self.fail = fail
    }

    func say(_ notice: String, canUndo: Bool = false) { tell(notice, canUndo) }

    @discardableResult
    func save(_ patch: MediaMetadataPatch, in paths: [String], notice: (AppText, Int) -> String) async -> Outcome {
        await run(notice) {
            await photos.apply(ApplyMetadataBatchPayloadDTO(filePaths: paths, patch: patch, undoGroupID: nil))
        }
    }

    /// One click is one action: a single undo reverts all of it.
    @discardableResult
    func save(
        _ edits: [PhotoEdit], naming faces: [FaceApprovalItemDTO] = [], notice: (AppText, Int) -> String
    ) async -> Outcome {
        let group = UUID().uuidString
        return await run(notice) {
            var results: [ApplyMetadataBatchResultDTO] = []
            if !faces.isEmpty {
                results.append(await photos.approveFaces(.init(approvals: faces, undoGroupID: group)))
            }
            for edit in edits {
                results.append(await photos.apply(.init(filePaths: edit.paths, patch: edit.patch, undoGroupID: group)))
            }
            return Self.merge(results)
        }
    }

    /// A photo that received two details counts once.
    private static func merge(_ results: [ApplyMetadataBatchResultDTO]) -> ApplyMetadataBatchResultDTO {
        let items = Dictionary(results.flatMap(\.updatedItems).map { ($0.filePath, $0) }) { _, latest in latest }
        return ApplyMetadataBatchResultDTO(
            updatedCount: items.isEmpty ? results.map(\.updatedCount).max() ?? 0 : items.count,
            failedCount: results.map(\.failedCount).reduce(0, +),
            firstError: results.lazy.compactMap(\.firstError).first,
            firstErrorCode: results.lazy.compactMap(\.firstErrorCode).first,
            updatedItems: Array(items.values)
        )
    }

    /// Videos have no field for stars that the other apps read.
    func rate(_ items: [MediaMetadataSummary], stars: Int) async {
        await saveStars(MediaMetadataPatch(rating: stars), in: items) { text, _ in text.ratedNotice(stars) }
    }

    func makeFavorites(_ items: [MediaMetadataSummary], _ isFavorite: Bool) async {
        await saveStars(MediaMetadataPatch(favorite: isFavorite), in: items) { $0.favoriteNotice(isFavorite, $1) }
    }

    private func saveStars(
        _ patch: MediaMetadataPatch, in items: [MediaMetadataSummary], notice: (AppText, Int) -> String
    ) async {
        let paths = items.filter { $0.mediaKind == .photo }.map(\.filePath)
        guard !paths.isEmpty else { return }
        await save(patch, in: paths, notice: notice)
    }

    @discardableResult
    func rotate(_ items: [MediaMetadataSummary], degreesClockwise: Int) async -> Outcome? {
        let paths = items.filter { $0.mediaKind == .photo }.map(\.filePath)
        guard !paths.isEmpty else { return nil }
        return await run({ $0.rotatedNotice($1) }) {
            await photos.rotate(paths, degreesClockwise: degreesClockwise, undoGroup: nil)
        }
    }

    /// Adds these faces to the ones that the photos already have.
    @discardableResult
    func approve(_ faces: [FaceApprovalItemDTO], notice: (AppText, Int) -> String) async -> Outcome {
        await run(notice) {
            await photos.approveFaces(ApproveFaceSuggestionsPayloadDTO(approvals: faces, undoGroupID: nil))
        }
    }

    func splitScan(_ path: String) async {
        isBusy = true
        defer { isBusy = false }
        do {
            let count = try await photos.splitScan(path).detectedCount
            say(count > 0 ? text().splitNotice(count) : text().nothingToSplit)
        } catch {
            fail(error)
        }
    }

    private func run(
        _ notice: (AppText, Int) -> String, _ edit: () async -> ApplyMetadataBatchResultDTO
    ) async -> Outcome {
        isBusy = true
        defer { isBusy = false }
        let result = await edit()
        let text = text()
        if let failure = text.failure(of: result) { fail(PlainFailure(message: failure)) }
        if result.updatedCount > 0 { say(notice(text, result.updatedCount), canUndo: true) }
        return Outcome(
            updatedCount: result.updatedCount, isComplete: result.failedCount == 0 && result.firstError == nil
        )
    }
}
