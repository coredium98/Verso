import CoreLocation
import Photos

public enum ApplePhotosFailure: Error {
    case notAllowed
    case notSaved
}

/// The library of the person in Apple Photos.
public struct ApplePhotosLibrary: PhotosLibrary {
    public init() {}

    /// Reading is needed too: to find an album by its name, and the photos that were already sent.
    public static func askAccess() async throws {
        guard await PHPhotoLibrary.requestAuthorization(for: .readWrite) == .authorized else {
            throw ApplePhotosFailure.notAllowed
        }
    }

    public func find(_ ids: [String]) -> [String: PictureSize?] {
        guard !ids.isEmpty else { return [:] }
        var found: [String: PictureSize?] = [:]
        PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil).enumerateObjects { asset, _, _ in
            let size = PictureSize(width: asset.pixelWidth, height: asset.pixelHeight)
            found.updateValue(size, forKey: asset.localIdentifier)
        }
        return found
    }

    /// Must stay away from the main thread, as Apple asks for `performChangesAndWait`.
    public func save(_ photo: OutgoingPhoto, as id: String?, inAlbum name: String?) throws -> String {
        let known = id.flatMap {
            PHAsset.fetchAssets(withLocalIdentifiers: [$0], options: nil).firstObject
        }
        let album = name.flatMap(Self.album)
        let isInAlbum = known.map { asset in album.map { Self.contains(asset, in: $0) } ?? false } ?? false
        let saved = SavedID()

        try PHPhotoLibrary.shared().performChangesAndWait {
            let item: PHObject?
            if let known {
                item = known
                if known.canPerform(.properties) {
                    Self.describe(PHAssetChangeRequest(for: known), with: photo)
                }
            } else {
                let request = PHAssetCreationRequest.forAsset()
                let file = URL(fileURLWithPath: photo.path)
                request.addResource(with: photo.isVideo ? .video : .photo, fileURL: file, options: nil)
                Self.describe(request, with: photo)
                item = request.placeholderForCreatedAsset
            }
            saved.id = item?.localIdentifier
            guard let item, let name, !isInAlbum else { return }
            let change = album.map { PHAssetCollectionChangeRequest(for: $0) }
                ?? PHAssetCollectionChangeRequest.creationRequestForAssetCollection(withTitle: name)
            change?.addAssets([item] as NSArray)
        }
        guard let id = saved.id else { throw ApplePhotosFailure.notSaved }
        return id
    }

    /// Only adds what Verso knows: nothing that was written in Apple Photos is emptied.
    private static func describe(_ request: PHAssetChangeRequest, with photo: OutgoingPhoto) {
        if let date = photo.date { request.creationDate = date }
        if let place = photo.place {
            request.location = CLLocation(latitude: place.latitude, longitude: place.longitude)
        }
        if photo.isFavorite { request.isFavorite = true }

        // Apple opened these to other apps with macOS 27. Verso is built with an older SDK that does
        // not know them yet, so they are called by their public names.
        guard #available(macOS 27, *) else { return }
        if let caption = photo.caption, request.responds(to: NSSelectorFromString("setCaption:")) {
            request.setValue(caption, forKey: "caption")
        }
        if photo.stars > 0, request.responds(to: NSSelectorFromString("setRating:")) {
            request.setValue(photo.stars, forKey: "rating")
        }
        let addKeyword = NSSelectorFromString("addKeyword:")
        if request.responds(to: addKeyword) {
            photo.keywords.forEach { _ = request.perform(addKeyword, with: $0) }
        }
    }

    /// The first album of the person with this name that accepts photos.
    private static func album(named name: String) -> PHAssetCollection? {
        let albums = PHAssetCollection.fetchAssetCollections(with: .album, subtype: .albumRegular, options: nil)
        var found: PHAssetCollection?
        albums.enumerateObjects { album, _, stop in
            guard album.localizedTitle == name, album.canPerform(.addContent) else { return }
            found = album
            stop.pointee = true
        }
        return found
    }

    private static func contains(_ asset: PHAsset, in album: PHAssetCollection) -> Bool {
        PHAsset.fetchAssets(in: album, options: nil).contains(asset)
    }

    /// Written by the block of changes, then read once it is done.
    private final class SavedID: @unchecked Sendable {
        var id: String?
    }
}
