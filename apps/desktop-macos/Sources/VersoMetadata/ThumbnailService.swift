import AppKit
import CryptoKit
import Foundation
import ImageIO
import os
import QuickLookThumbnailing
import VersoCore

/// Bounded LIFO concurrency limiter so fast scrolling prioritizes visible thumbnails and cancels stale offscreen work before decoding 68 MB TIFFs.
actor ThumbnailDecodeLimiter {
    private let maxConcurrent: Int
    private var activeCount = 0
    private struct Waiter {
        let id: UUID
        let continuation: CheckedContinuation<Bool, Never>
    }
    private var waiters: [Waiter] = []

    init(maxConcurrent: Int = min(6, max(2, ProcessInfo.processInfo.activeProcessorCount / 2))) {
        self.maxConcurrent = maxConcurrent
    }

    func acquire() async -> Bool {
        if Task.isCancelled { return false }
        if activeCount < maxConcurrent {
            activeCount += 1
            return true
        }
        let waiterID = UUID()
        return await withTaskCancellationHandler {
            await withCheckedContinuation { (cont: CheckedContinuation<Bool, Never>) in
                if Task.isCancelled {
                    cont.resume(returning: false)
                    return
                }
                waiters.append(Waiter(id: waiterID, continuation: cont))
            }
        } onCancel: {
            Task { await self.cancelWaiter(id: waiterID) }
        }
    }

    private func cancelWaiter(id: UUID) {
        if let idx = waiters.firstIndex(where: { $0.id == id }) {
            let waiter = waiters.remove(at: idx)
            waiter.continuation.resume(returning: false)
        }
    }

    func release() {
        // LIFO pop: resume the most recently requested (currently visible) thumbnail first!
        while let next = waiters.popLast() {
            next.continuation.resume(returning: true)
            return
        }
        activeCount = max(0, activeCount - 1)
    }
}

/// Persistent L1 (RAM NSCache) + L2 (Disk SHA-256 JPEG cache) thumbnail service with macOS QuickLook cloud-thumbnail support.
/// Survives WKWebView window teardown and never forces full iCloud downloads on evicted files.
public final class ThumbnailService: @unchecked Sendable {
    public static let shared = ThumbnailService(diskCacheDirectory: ThumbnailService.defaultDiskCacheDirectory())

    private let memoryCache: NSCache<NSString, NSData> = {
        let cache = NSCache<NSString, NSData>()
        cache.countLimit = 2_500
        cache.totalCostLimit = 128 * 1024 * 1024
        return cache
    }()

    private let diskCacheDirectory: URL?
    private let limiter = ThumbnailDecodeLimiter()
    private let diskLimitBytes: Int
    private let cleanupQueue = DispatchQueue(label: "io.github.coredium98.Verso.thumbnail-cleanup", qos: .background)
    private let writtenBytes = OSAllocatedUnfairLock(initialState: 0)

    public init(diskCacheDirectory: URL?, diskLimitBytes: Int = 1_000_000_000) {
        self.diskCacheDirectory = diskCacheDirectory
        self.diskLimitBytes = diskLimitBytes
        if let dir = diskCacheDirectory {
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            cleanupQueue.asyncAfter(deadline: .now() + 30) { [weak self] in self?.removeOldestFromDisk() }
        }
    }

    /// Brings the disk cache back under its limit by removing the thumbnails used the longest ago.
    func removeOldestFromDisk() {
        guard let directory = diskCacheDirectory else { return }
        let keys: Set<URLResourceKey> = [.isRegularFileKey, .fileSizeKey, .contentModificationDateKey]
        guard let files = FileManager.default.enumerator(at: directory, includingPropertiesForKeys: Array(keys)) else {
            return
        }
        var thumbnails: [(url: URL, size: Int, lastUse: Date)] = []
        for case let url as URL in files {
            guard let values = try? url.resourceValues(forKeys: keys), values.isRegularFile == true else { continue }
            thumbnails.append((url, values.fileSize ?? 0, values.contentModificationDate ?? .distantPast))
        }
        var total = thumbnails.reduce(0) { $0 + $1.size }
        guard total > diskLimitBytes else { return }
        // Going lower than the limit avoids doing this again after every new thumbnail.
        for thumbnail in thumbnails.sorted(by: { $0.lastUse < $1.lastUse }) where total > diskLimitBytes / 10 * 8 {
            if (try? FileManager.default.removeItem(at: thumbnail.url)) != nil {
                total -= thumbnail.size
            }
        }
    }

    /// The modification date of a cached file is the last time it was useful.
    private func keepOnDisk(_ url: URL) {
        let dayAgo = Date().addingTimeInterval(-86_400)
        guard let date = try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate,
              date < dayAgo else { return }
        try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: url.path)
    }

    public static func defaultDiskCacheDirectory() -> URL? {
        guard let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
            return nil
        }
        return base
            .appendingPathComponent("io.github.coredium98.Verso", isDirectory: true)
            .appendingPathComponent("Thumbnails-v1", isDirectory: true)
    }

    /// Normalizes arbitrary pixel requests into standard buckets so grid/list/retina sizes share cache entries efficiently.
    public static func bucketPixelSize(_ requested: Int) -> Int {
        let clamped = min(max(requested, 80), 2400)
        switch clamped {
        case ..<140: return 128
        case ..<280: return 256
        case ..<440: return 384
        case ..<760: return 640
        case ..<1300: return 1200
        default: return 2048
        }
    }

    /// Fast synchronous L1 RAM lookup so cached thumbnails return on frame 0 without async hop.
    public func cachedInMemory(filePath: String, mtimeHint: Int64, requestedSize: Int, cropParam: String?) -> Data? {
        let bucket = Self.bucketPixelSize(requestedSize)
        let key = Self.cacheKey(filePath: filePath, mtimeMs: mtimeHint, bucketSize: bucket, cropParam: cropParam)
        if mtimeHint > 0, let data = memoryCache.object(forKey: key as NSString) {
            return data as Data
        }
        return nil
    }

    public func thumbnailJPEG(
        forFilePath rawPath: String,
        mtimeHint: Int64 = 0,
        requestedSize: Int = 320,
        cropParam: String? = nil
    ) async -> Data? {
        let bucket = Self.bucketPixelSize(requestedSize)
        let resolved = MediaMetadataInspector.resolveFileURLAndCloudState(rawPath: rawPath)
        let mtimeMs = mtimeHint > 0 ? mtimeHint : resolved.modifiedAtUnixMs
        let key = Self.cacheKey(
            filePath: resolved.canonicalPath,
            mtimeMs: mtimeMs,
            bucketSize: bucket,
            cropParam: cropParam
        )

        if let mem = memoryCache.object(forKey: key as NSString) {
            return mem as Data
        }

        // L2 Disk Cache check (fast ~0.2ms read, before taking a heavy decode slot)
        let diskURL = diskFileURL(forKey: key)
        if let diskURL,
           let diskData = try? Data(contentsOf: diskURL),
           !diskData.isEmpty {
            keepOnDisk(diskURL)
            memoryCache.setObject(diskData as NSData, forKey: key as NSString, cost: diskData.count)
            return diskData
        }

        if Task.isCancelled { return nil }
        let acquired = await limiter.acquire()
        guard acquired else { return nil }
        defer { Task { await limiter.release() } }

        if Task.isCancelled { return nil }
        // Re-check L1 in case another concurrent request for the same image just finished
        if let mem = memoryCache.object(forKey: key as NSString) {
            return mem as Data
        }

        let generated = await Self.generateJPEG(
            fileURL: resolved.url,
            isCloudEvicted: resolved.isCloudEvicted,
            bucketSize: bucket,
            cropParam: cropParam
        )

        guard let generated, !generated.isEmpty else {
            return nil
        }

        // Always persist completed decode to L1 + L2 even if caller cancelled right at the end so work is never wasted!
        memoryCache.setObject(generated as NSData, forKey: key as NSString, cost: generated.count)
        if let diskURL {
            try? FileManager.default.createDirectory(
                at: diskURL.deletingLastPathComponent(),
                withIntermediateDirectories: true
            )
            try? generated.write(to: diskURL, options: .atomic)
            let cleanupIsDue = writtenBytes.withLock { written in
                written += generated.count
                guard written > diskLimitBytes / 10 else { return false }
                written = 0
                return true
            }
            if cleanupIsDue {
                cleanupQueue.async { [weak self] in self?.removeOldestFromDisk() }
            }
        }
        return generated
    }

    private func diskFileURL(forKey key: String) -> URL? {
        guard let dir = diskCacheDirectory else { return nil }
        let digest = SHA256.hash(data: Data(key.utf8))
        let hex = digest.map { String(format: "%02x", $0) }.joined()
        let shard = String(hex.prefix(2))
        return dir
            .appendingPathComponent(shard, isDirectory: true)
            .appendingPathComponent("\(hex).jpg")
    }

    private static func cacheKey(filePath: String, mtimeMs: Int64, bucketSize: Int, cropParam: String?) -> String {
        "\(filePath)|\(mtimeMs)|\(bucketSize)|\(cropParam ?? "")"
    }

    private static func generateJPEG(
        fileURL: URL,
        isCloudEvicted: Bool,
        bucketSize: Int,
        cropParam: String?
    ) async -> Data? {
        // 1. Cropped face avatar (only for locally available photos; never download 68 MB evicted cloud files for avatars)
        if let cropStr = cropParam, !cropStr.isEmpty {
            if isCloudEvicted { return nil }
            let parts = cropStr.split(separator: ",").compactMap { Double($0) }
            if parts.count == 4 {
                return FaceMatcher.createCroppedFaceJPEG(
                    forFilePath: fileURL.path,
                    x: parts[0],
                    y: parts[1],
                    width: parts[2],
                    height: parts[3],
                    maxPixelSize: bucketSize
                )
            }
        }

        // 2. Evicted iCloud files: use macOS QuickLook cloud-cached thumbnail ONLY (zero full-file download!)
        if isCloudEvicted {
            return await quickLookThumbnailJPEG(
                for: fileURL,
                maxPixelSize: bucketSize,
                types: [.thumbnail, .lowQualityThumbnail]
            )
        }

        let kind = MediaKind.classify(filename: fileURL.lastPathComponent)

        // 3. Videos: extract representative frame via QuickLook system thumbnailer
        if kind == .video {
            return await quickLookThumbnailJPEG(
                for: fileURL,
                maxPixelSize: bucketSize,
                types: [.thumbnail, .lowQualityThumbnail]
            )
        }

        // 4. Local photos (including 70 MB .tif scans): decode directly in-process via ImageIO (~2x faster than XPC QuickLook)
        return ThumbnailEncoder.createThumbnailJPEG(
            forFilePath: fileURL.path,
            maxPixelSize: bucketSize
        )
    }

    private static func quickLookThumbnailJPEG(
        for fileURL: URL,
        maxPixelSize: Int,
        types: QLThumbnailGenerator.Request.RepresentationTypes
    ) async -> Data? {
        let size = CGSize(width: CGFloat(maxPixelSize), height: CGFloat(maxPixelSize))
        let request = QLThumbnailGenerator.Request(
            fileAt: fileURL,
            size: size,
            scale: 1.0,
            representationTypes: types
        )
        request.iconMode = false

        return await withCheckedContinuation { (continuation: CheckedContinuation<Data?, Never>) in
            QLThumbnailGenerator.shared.generateBestRepresentation(for: request) { representation, _ in
                guard let cgImage = representation?.cgImage else {
                    continuation.resume(returning: nil)
                    return
                }
                let data = ThumbnailEncoder.encodeJPEG(cgImage: cgImage, maxPixelSize: maxPixelSize)
                continuation.resume(returning: data)
            }
        }
    }
}
