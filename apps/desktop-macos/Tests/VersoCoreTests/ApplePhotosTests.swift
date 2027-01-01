import Foundation
import Testing
@testable import VersoMetadata

@Suite("Apple Photos")
struct ApplePhotosTests {
    private func photo(_ name: String, width: Int = 40, rating: Int? = nil) -> OutgoingPhoto {
        OutgoingPhoto(MediaMetadataSummary(
            filePath: "/archive/\(name)", filename: name, mediaKind: .photo, fileSizeBytes: 1,
            pixelWidth: width, pixelHeight: 30, rating: rating
        ))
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

    /// Nothing here opens the library of the person: only what Verso remembers, and what it decides.
    @Test("Updates a photo that was already sent, and adds again one that was removed or replaced")
    func neverSendsTwice() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let core = makeSharedCore(in: folder)
        for name in ["a", "b", "c", "d"] {
            let _: Int? = try core.call("rememberApplePhoto", ["path": "/archive/\(name).jpg", "id": name])
        }

        let photos = [photo("a.jpg"), photo("b.jpg", width: 900), photo("c.jpg"), photo("d.jpg"), photo("new.jpg")]
        let sent: [String: String] = try core.call("sentToApplePhotos", photos.map(\.path))
        #expect(sent.count == 4)
        // `a` was turned by a quarter, `b` is another photo now, `c` was removed, `d` has no known size.
        let size = PictureSize(width: 30, height: 40)
        let known = ApplePhotosSender.stillThere(photos, sent: sent, found: ["a": size, "b": size, "d": nil])
        #expect(known == ["/archive/a.jpg": "a", "/archive/d.jpg": "d"])
    }
}
