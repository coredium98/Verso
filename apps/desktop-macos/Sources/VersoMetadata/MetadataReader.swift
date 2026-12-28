import Foundation

/// Lists what photos contain. The shared core remembers it, so an unchanged photo is opened once.
public struct MetadataReader: Sendable {
    public typealias File = (path: String, relativeFolder: String)

    /// Saved together, so that an interrupted reading of a large folder is not lost.
    private static let batchSize = 200

    private let core: SharedCore

    public init(core: SharedCore) {
        self.core = core
    }

    /// Answers without opening any photo. `metadataLoaded` is `false` for those left to `read`.
    public func known(_ files: [File]) -> [MediaMetadataSummary] {
        let found = files.compactMap { file in
            MediaMetadataInspector.fastSummary(
                fileURL: URL(fileURLWithPath: file.path),
                relativeFolder: file.relativeFolder
            )
        }
        // Without the core's memory, the photos are only read again.
        return (try? core.recallMetadata(found)) ?? found
    }

    /// Opens the photos that are not known yet. Never downloads one from the cloud, and leaves out
    /// those that disappeared.
    public func read(_ files: [File], maxConcurrency: Int = 8) async -> [MediaMetadataSummary] {
        var items = known(files)
        let unread = items.indices.filter { !items[$0].metadataLoaded }
        var gone = Set<Int>()
        for start in stride(from: 0, to: unread.count, by: Self.batchSize) {
            if Task.isCancelled { break }
            let batch = unread[start..<min(start + Self.batchSize, unread.count)]
            let fresh = await Self.inspect(batch.map { ($0, items[$0]) }, maxConcurrency: maxConcurrency)
            let completed = remember(Array(fresh.values))
            for index in batch {
                if let item = fresh[index] {
                    items[index] = completed[item.filePath] ?? item
                } else {
                    gone.insert(index)
                }
            }
        }
        return gone.isEmpty ? items : items.indices.filter { !gone.contains($0) }.map { items[$0] }
    }

    /// Opens these photos now, even those that are already known.
    public func readAgain(_ paths: [String], allowCloudDownload: Bool = true) -> [MediaMetadataSummary] {
        let items = paths.compactMap {
            MediaMetadataInspector.inspect(filePath: $0, allowCloudDownload: allowCloudDownload)
        }
        let completed = remember(items)
        return items.map { completed[$0.filePath] ?? $0 }
    }

    /// Without the core's memory, the photos are only read again.
    private func remember(_ items: [MediaMetadataSummary]) -> [String: MediaMetadataSummary] {
        let completed = (try? core.saveMetadata(items)) ?? []
        return Dictionary(completed.map { ($0.filePath, $0) }) { _, latest in latest }
    }

    private static func inspect(
        _ items: [(index: Int, item: MediaMetadataSummary)],
        maxConcurrency: Int
    ) async -> [Int: MediaMetadataSummary] {
        await withTaskGroup(of: (Int, MediaMetadataSummary?).self) { group in
            var remaining = items.makeIterator()
            func inspectNext() {
                guard let (index, item) = remaining.next() else { return }
                group.addTask {
                    let path = item.filePath
                    return (index, MediaMetadataInspector.inspect(filePath: path, relativeFolder: item.relativeFolder))
                }
            }
            for _ in 0..<maxConcurrency {
                inspectNext()
            }
            var fresh: [Int: MediaMetadataSummary] = [:]
            while let (index, item) = await group.next() {
                fresh[index] = item
                inspectNext()
            }
            return fresh
        }
    }
}

extension SharedCore {
    /// Completes `photos` with what was already read from the same version of their files.
    func recallMetadata(_ photos: [MediaMetadataSummary]) throws -> [MediaMetadataSummary] {
        photos.isEmpty ? [] : try call("recallMetadata", photos)
    }

    /// Answers with the photos that macOS cannot read alone, completed: the RAW photos with an
    /// `.xmp` file, and the Photoshop files.
    func saveMetadata(_ photos: [MediaMetadataSummary]) throws -> [MediaMetadataSummary] {
        photos.isEmpty ? [] : try call("saveMetadata", photos)
    }

    /// Completes a copy of a RAW photo with what its `.xmp` file says.
    func carrySidecar(from source: URL, to exported: URL) throws {
        let _: Int? = try call("carrySidecar", ["source": source.path, "exported": exported.path])
    }
}
