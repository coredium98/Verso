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

/// The library of Apple Photos, or a stand-in for the tests.
public protocol PhotosLibrary: Sendable {
    /// The photos that are still in the library, by identifier. The size is `nil` when unknown.
    func find(_ ids: [String]) throws -> [String: PictureSize?]
    /// Adds a photo, or only updates what is known about the one that has `id`. Gives its identifier.
    func save(_ photo: OutgoingPhoto, as id: String?, inAlbum album: String?) throws -> String
}

/// Sends photos to Apple Photos. A photo that was already sent is updated, not added twice.
public struct ApplePhotosSender: Sendable {
    public struct Outcome: Encodable, Sendable, Equatable {
        public var addedCount = 0
        public var updatedCount = 0
        public var failedCount = 0
        public var firstError: String?
    }

    private let library: any PhotosLibrary
    private let core: SharedCore

    public init(library: any PhotosLibrary, core: SharedCore) {
        self.library = library
        self.core = core
    }

    /// Blocks until every photo is sent.
    public func send(_ photos: [OutgoingPhoto], toAlbum album: String?) throws -> Outcome {
        let sent: [String: String] = try core.call("sentToApplePhotos", photos.map(\.path))
        let found = try library.find(Array(sent.values))
        var outcome = Outcome()
        // Apple does not say what happens to the other changes of a group when one of them fails.
        // One by one, no photo is ever sent twice.
        for photo in photos {
            let known = sent[photo.path].flatMap { id in
                found[id].flatMap { Self.isSame($0, photo.size) ? id : nil }
            }
            do {
                let id = try library.save(photo, as: known, inAlbum: album)
                if known == nil {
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

    /// Another photo can have taken the name of the one that was sent.
    private static func isSame(_ sent: PictureSize?, _ now: PictureSize?) -> Bool {
        guard let sent, let now else { return true }
        return sent == now
    }
}
