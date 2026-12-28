import Foundation

/// Persistent + in-memory metadata cache keyed by canonical file path and validated against `(fileSizeBytes, modifiedAtUnixMs)`.
/// Eliminates redundant ImageIO EXIF/XMP parsing across folder clicks, tab switches, and app restarts.
public final class MetadataCache: @unchecked Sendable {
    public static let shared = MetadataCache(cacheFileURL: MetadataCache.defaultCacheFileURL())

    private struct Entry: Codable, Sendable {
        var fileSizeBytes: Int64
        var modifiedAtUnixMs: Int64
        var summary: MediaMetadataSummary
    }

    private let lock = NSLock()
    private var entries: [String: Entry] = [:]
    /// Order of use since launch. Entries that were not used yet are the first to go.
    private var lastUse: [String: UInt64] = [:]
    private var useCount: UInt64 = 0
    private let cacheFileURL: URL?
    private let persistQueue = DispatchQueue(label: "io.github.coredium98.Verso.metadata-cache", qos: .utility)
    private var pendingPersistWork: DispatchWorkItem?
    private let maxEntries: Int

    public init(cacheFileURL: URL?, maxEntries: Int = 25_000) {
        self.cacheFileURL = cacheFileURL
        self.maxEntries = maxEntries
        if let url = cacheFileURL,
           let data = try? Data(contentsOf: url),
           let decoded = try? JSONDecoder().decode([String: Entry].self, from: data) {
            self.entries = decoded
        }
    }

    public static func defaultCacheFileURL() -> URL? {
        guard let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
            return nil
        }
        let dir = base.appendingPathComponent("io.github.coredium98.Verso", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("metadata-cache-v1.json")
    }

    public func lookup(
        filePath: String,
        fileSizeBytes: Int64,
        modifiedAtUnixMs: Int64,
        relativeFolder: String = ""
    ) -> MediaMetadataSummary? {
        guard modifiedAtUnixMs > 0 else { return nil }
        lock.lock()
        defer { lock.unlock() }
        guard let hit = entries[filePath],
              hit.fileSizeBytes == fileSizeBytes,
              hit.modifiedAtUnixMs == modifiedAtUnixMs else {
            return nil
        }
        markUsedLocked(filePath)
        var copy = hit.summary
        copy.relativeFolder = relativeFolder
        return copy
    }

    public func store(_ summary: MediaMetadataSummary) {
        guard summary.modifiedAtUnixMs > 0, summary.metadataLoaded else { return }
        lock.lock()
        if entries.count >= maxEntries && entries[summary.filePath] == nil {
            // Drop the 10% used the longest ago.
            let oldest = entries.keys.sorted { lastUse[$0, default: 0] < lastUse[$1, default: 0] }
            for key in oldest.prefix(max(1, maxEntries / 10)) {
                entries.removeValue(forKey: key)
                lastUse.removeValue(forKey: key)
            }
        }
        markUsedLocked(summary.filePath)
        var storedSummary = summary
        storedSummary.relativeFolder = ""
        entries[summary.filePath] = Entry(
            fileSizeBytes: summary.fileSizeBytes,
            modifiedAtUnixMs: summary.modifiedAtUnixMs,
            summary: storedSummary
        )
        schedulePersistLocked()
        lock.unlock()
    }

    private func markUsedLocked(_ filePath: String) {
        useCount += 1
        lastUse[filePath] = useCount
    }

    public func invalidate(filePath: String) {
        let standardized = URL(fileURLWithPath: filePath).standardizedFileURL.path
        lock.lock()
        let removedA = entries.removeValue(forKey: filePath) != nil
        let removedB = entries.removeValue(forKey: standardized) != nil
        if removedA || removedB {
            schedulePersistLocked()
        }
        lock.unlock()
    }

    public func flushSynchronously() {
        guard let url = cacheFileURL else { return }
        lock.lock()
        pendingPersistWork?.cancel()
        pendingPersistWork = nil
        let snapshot = entries
        lock.unlock()
        Self.writeSnapshot(snapshot, to: url)
    }

    private func schedulePersistLocked() {
        guard let url = cacheFileURL else { return }
        pendingPersistWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.lock.lock()
            let snapshot = self.entries
            self.lock.unlock()
            Self.writeSnapshot(snapshot, to: url)
        }
        pendingPersistWork = work
        persistQueue.asyncAfter(deadline: .now() + 1.5, execute: work)
    }

    private static func writeSnapshot(_ snapshot: [String: Entry], to url: URL) {
        guard let data = try? JSONEncoder().encode(snapshot) else { return }
        try? FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        try? data.write(to: url, options: .atomic)
    }
}
