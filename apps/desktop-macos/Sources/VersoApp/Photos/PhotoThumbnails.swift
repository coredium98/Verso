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
        ready.object(forKey: key(photo, side))
    }

    func load(_ photo: MediaMetadataSummary, side: Int) async -> NSImage? {
        let key = key(photo, side)
        if let image = ready.object(forKey: key) { return image }
        let decoded = await Task.detached(priority: .userInitiated) { () -> CGImage? in
            let data = await ThumbnailService.shared.thumbnailJPEG(
                forFilePath: photo.filePath, mtimeHint: photo.modifiedAtUnixMs, requestedSize: side
            )
            guard let data, let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
            // Decoded here, so that scrolling never waits for it.
            let options = [kCGImageSourceShouldCacheImmediately: true] as CFDictionary
            return CGImageSourceCreateImageAtIndex(source, 0, options)
        }.value
        guard let decoded else { return nil }
        let image = NSImage(cgImage: decoded, size: NSSize(width: decoded.width, height: decoded.height))
        ready.setObject(image, forKey: key, cost: decoded.bytesPerRow * decoded.height)
        return image
    }

    private func key(_ photo: MediaMetadataSummary, _ side: Int) -> NSString {
        "\(ThumbnailService.bucketPixelSize(side))|\(photo.modifiedAtUnixMs)|\(photo.filePath)" as NSString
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
