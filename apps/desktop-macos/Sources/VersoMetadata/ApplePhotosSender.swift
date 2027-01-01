import CoreLocation
import Foundation

/// What Apple Photos receives about one photo or video.
public struct OutgoingPhoto: Sendable, Equatable {
    public let path: String
    public let isVideo: Bool
    /// `nil` when the date is not known. Apple Photos then finds one itself.
    public let date: Date?
    public let place: GPSCoordinate?
    /// From 0 to 5.
    public let stars: Int
    public let caption: String?
    /// Apple Photos does not let another app name the faces. Their names become keywords.
    public let keywords: [String]
    let size: PictureSize?

    /// The other apps only know stars, so a favorite is a photo with all of them.
    public var isFavorite: Bool { stars == 5 }

    public init(_ photo: MediaMetadataSummary) {
        path = photo.filePath
        isVideo = photo.mediaKind == .video
        date = PhotoExportEngine.parseEXIFDateToFoundationDate(photo.captureDateRaw)
        place = photo.gps
        stars = photo.rating ?? 0
        caption = photo.caption.flatMap { $0.isEmpty ? nil : $0 }
        keywords = photo.people
        size = PictureSize(width: photo.pixelWidth, height: photo.pixelHeight)
    }
}

/// The same for a photo that was only turned.
public struct PictureSize: Sendable, Equatable {
    let shortSide: Int
    let longSide: Int

    init?(width: Int?, height: Int?) {
        guard let width, let height, width > 0, height > 0 else { return nil }
        shortSide = min(width, height)
        longSide = max(width, height)
    }
}

/// Sends photos to Apple Photos. A photo that was already sent is updated, not added twice.
public struct ApplePhotosSender: Sendable {
    public struct Outcome: Encodable, Sendable, Equatable {
        public var addedCount = 0
        public var updatedCount = 0
        public var failedCount = 0
        public var firstError: String?
    }

    private let library = ApplePhotosLibrary()
    private let core: SharedCore

    public init(core: SharedCore) {
        self.core = core
    }

    /// Blocks until every photo is sent.
    public func send(_ photos: [OutgoingPhoto], toAlbum album: String?) throws -> Outcome {
        let sent: [String: String] = try core.call("sentToApplePhotos", photos.map(\.path))
        let known = Self.stillThere(photos, sent: sent, found: library.find(Array(sent.values)))
        var outcome = Outcome()
        // Apple does not say what happens to the other changes of a group when one of them fails.
        // One by one, no photo is ever sent twice.
        for photo in photos {
            do {
                let knownID = known[photo.path]
                let id = try library.save(photo, as: knownID, inAlbum: album)
                if knownID == nil {
                    // Kept right away: the sending can be interrupted.
                    let _: Int? = try core.call("rememberApplePhoto", ["path": photo.path, "id": id])
                    outcome.addedCount += 1
                } else {
                    outcome.updatedCount += 1
                }
            } catch {
                outcome.failedCount += 1
                outcome.firstError = outcome.firstError ?? error.localizedDescription
            }
        }
        return outcome
    }

    /// The photos to update, with their identifier. The others are added. `sent` is what Verso sent
    /// before, and `found` what Apple Photos still has of it. Another photo can have taken the name of
    /// the one that was sent.
    static func stillThere(
        _ photos: [OutgoingPhoto], sent: [String: String], found: [String: PictureSize?]
    ) -> [String: String] {
        var known: [String: String] = [:]
        for photo in photos {
            guard let id = sent[photo.path], let size = found[id] else { continue }
            if let size, let now = photo.size, size != now { continue }
            known[photo.path] = id
        }
        return known
    }
}
