import AppKit
import VersoMetadata

/// The small pictures of the grid and of the list, ready to draw.
@MainActor
final class PhotoThumbnails {
    static let shared = PhotoThumbnails()

    private let ready = NSCache<NSString, NSImage>()

    private init() {
        ready.totalCostLimit = 192 * 1024 * 1024
    }

    /// `side` is in pixels.
    func ready(_ photo: MediaMetadataSummary, side: Int) -> NSImage? {
        ready.object(forKey: Self.key(photo.filePath, photo.modifiedAtUnixMs, side))
    }

    func load(_ photo: MediaMetadataSummary, side: Int) async -> NSImage? {
        await load(path: photo.filePath, modified: photo.modifiedAtUnixMs, side: side)
    }

    /// `crop` is a part of the photo, such as a face.
    func load(path: String, modified: Int64, side: Int, crop: String? = nil) async -> NSImage? {
        let key = Self.key(path, modified, side, crop)
        if let image = ready.object(forKey: key) { return image }
        let decoding = Task.detached(priority: .userInitiated) { () -> CGImage? in
            let data = await ThumbnailService.shared.thumbnailJPEG(
                forFilePath: path, mtimeHint: modified, requestedSize: side, cropParam: crop
            )
            guard let data, let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
            // Decoded here, so that scrolling never waits for it.
            let options = [kCGImageSourceShouldCacheImmediately: true] as CFDictionary
            return CGImageSourceCreateImageAtIndex(source, 0, options)
        }
        // A photo that left the screen leaves its place to those that are on it.
        let decoded = await withTaskCancellationHandler { await decoding.value } onCancel: { decoding.cancel() }
        guard let decoded else { return nil }
        let image = NSImage(cgImage: decoded, size: NSSize(width: decoded.width, height: decoded.height))
        ready.setObject(image, forKey: key, cost: decoded.bytesPerRow * decoded.height)
        return image
    }

    private static func key(_ path: String, _ modified: Int64, _ side: Int, _ crop: String? = nil) -> NSString {
        "\(ThumbnailService.bucketPixelSize(side))|\(modified)|\(crop ?? "")|\(path)" as NSString
    }
}

/// A picture that arrives after its view. The previous one stays until then.
@MainActor
final class ThumbnailLoader {
    private var loading: Task<Void, Never>?
    private var wanted: (path: String, modified: Int64, side: Int)?

    func show(_ photo: MediaMetadataSummary, side: Int, _ display: @escaping (NSImage?) -> Void) {
        let next = (photo.filePath, photo.modifiedAtUnixMs, ThumbnailService.bucketPixelSize(side))
        if let wanted, wanted == next { return }
        let isOtherPhoto = wanted?.path != photo.filePath
        loading?.cancel()
        wanted = next
        if let image = PhotoThumbnails.shared.ready(photo, side: side) { return display(image) }
        if isOtherPhoto { display(nil) }
        loading = Task {
            let image = await PhotoThumbnails.shared.load(photo, side: side)
            guard !Task.isCancelled else { return }
            display(image)
        }
    }

    func cancel() {
        loading?.cancel()
        wanted = nil
    }
}
