import VersoMetadata

/// Sends photos to Apple Photos, one group after the other.
@MainActor
final class ApplePhotosController {
    private let core: SharedCore
    private var latest: Task<ApplePhotosSender.Outcome, any Error>?

    init(core: SharedCore) {
        self.core = core
    }

    /// Without `album`, the photos only go to the library.
    func send(_ paths: [String], toAlbum album: String?) async throws -> ApplePhotosSender.Outcome {
        // Two groups can hold the same photo: the second one must know what the first one added.
        let previous = latest
        let sending = Task { [core] in
            _ = await previous?.result
            try await ApplePhotosLibrary.askAccess()
            let photos = await MetadataReader(core: core).read(paths.map { ($0, "") }).map(OutgoingPhoto.init)
            let missingCount = paths.count - photos.count
            return try await BlockingWork.run { () throws -> ApplePhotosSender.Outcome in
                let sender = ApplePhotosSender(library: ApplePhotosLibrary(), core: core)
                var outcome = try sender.send(photos, toAlbum: album)
                outcome.failedCount += missingCount
                return outcome
            }
        }
        latest = sending
        return try await sending.value
    }
}
