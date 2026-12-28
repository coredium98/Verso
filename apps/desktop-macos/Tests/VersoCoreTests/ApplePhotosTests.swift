import Foundation
import Testing
@testable import VersoMetadata

@Suite("Apple Photos")
struct ApplePhotosTests {
    /// Stands in for the library of the person, which tests must never touch.
    private final class MemoryLibrary: PhotosLibrary, @unchecked Sendable {
        struct Refused: Error {}

        var photos: [String: OutgoingPhoto] = [:]
        var albums: [String: Set<String>] = [:]
        var refusedNames: Set<String> = []

        func find(_ ids: [String]) -> [String: PictureSize?] {
            photos.filter { ids.contains($0.key) }.mapValues(\.size)
        }

        func save(_ photo: OutgoingPhoto, as id: String?, inAlbum album: String?) throws -> String {
            guard !refusedNames.contains(URL(fileURLWithPath: photo.path).lastPathComponent) else { throw Refused() }
            let id = id ?? UUID().uuidString
            photos[id] = photo
            if let album { albums[album, default: []].insert(id) }
            return id
        }
    }

    private func photo(_ name: String, width: Int = 40, rating: Int? = nil) -> OutgoingPhoto {
        OutgoingPhoto(MediaMetadataSummary(
            filePath: "/archive/\(name)", filename: name, mediaKind: .photo, fileSizeBytes: 1,
            pixelWidth: width, pixelHeight: 30, rating: rating
        ))
    }

    private func counts(_ outcome: ApplePhotosSender.Outcome) -> [Int] {
        [outcome.addedCount, outcome.updatedCount, outcome.failedCount]
    }

    @Test("Takes the date, the place, the favorite, the caption and the names")
    func describesAPhoto() throws {
        let summary = MediaMetadataSummary(
            filePath: "/archive/a.jpg", filename: "a.jpg", mediaKind: .photo, fileSizeBytes: 1,
            captureDateRaw: "1978:07:15 14:30:00", gps: GPSCoordinate(latitude: 46.8, longitude: -71.2),
            caption: "Au chalet", rating: 5, people: ["Rose"]
        )
        let sent = OutgoingPhoto(summary)
        let date = try #require(sent.date)
        let parts = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day, .hour], from: date)
        #expect(parts == DateComponents(year: 1978, month: 7, day: 15, hour: 14))
        #expect(sent.place?.latitude == 46.8)
        #expect(sent.isFavorite)
        #expect(sent.caption == "Au chalet")
        #expect(sent.keywords == ["Rose"])
        #expect(photo("b.jpg", rating: 4).date == nil)
        #expect(!photo("b.jpg", rating: 4).isFavorite)
    }

    @Test("Updates a photo that was already sent, and adds again one that was removed or replaced")
    func neverSendsTwice() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let library = MemoryLibrary()
        library.refusedNames = ["c.jpg"]
        let sender = ApplePhotosSender(library: library, core: makeSharedCore(in: folder))
        let photos = ["a.jpg", "b.jpg", "c.jpg"].map { photo($0) }

        let first = try sender.send(photos, toAlbum: nil)
        #expect(counts(first) == [2, 0, 1])
        #expect(first.firstError != nil)

        library.refusedNames = []
        let second = try sender.send(photos, toAlbum: "Mamie")
        #expect(counts(second) == [1, 2, 0])
        #expect(library.photos.count == 3)
        #expect(library.albums["Mamie"]?.count == 3)

        let removed = try #require(library.photos.first { $0.value.path == "/archive/a.jpg" }?.key)
        library.photos[removed] = nil
        let replaced = photo("b.jpg", width: 900)
        let third = try sender.send([photos[0], replaced, photos[2]], toAlbum: nil)
        #expect(counts(third) == [2, 1, 0])
        // Turned by a quarter: still the same photo.
        #expect(PictureSize(width: 30, height: 40) == PictureSize(width: 40, height: 30))
    }
}
