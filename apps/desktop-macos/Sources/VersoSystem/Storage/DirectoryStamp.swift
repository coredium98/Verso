import Darwin
import Foundation

/// Identifies the content of a directory: adding, removing or renaming an entry changes it.
public struct DirectoryStamp: Equatable, Sendable {
    private let inode: UInt64
    private let seconds: Int
    private let nanoseconds: Int

    /// `nil` when the path is not a directory, or when it changed so recently that some disks could
    /// give the same time to a later change.
    public init?(settledDirectory path: String, now: Date = Date()) {
        var info = stat()
        guard lstat(path, &info) == 0, info.st_mode & S_IFMT == S_IFDIR else { return nil }
        seconds = info.st_mtimespec.tv_sec
        nanoseconds = info.st_mtimespec.tv_nsec
        inode = UInt64(info.st_ino)
        guard now.timeIntervalSince1970 - Double(seconds) > 3 else { return nil }
    }
}

/// Remembers what was computed from a directory until its content changes.
public final class DirectoryCache<Context: Equatable & Sendable, Value: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private let limit: Int
    private var entries: [String: (stamp: DirectoryStamp, context: Context, value: Value)] = [:]

    public init(limit: Int = 5_000) {
        self.limit = limit
    }

    /// `context` holds everything else the value depends on.
    public func value(for path: String, context: Context, compute: () -> Value) -> Value {
        // Read before computing: a change during the work is then seen as a new content.
        let stamp = DirectoryStamp(settledDirectory: path)
        if let stamp, let known = lock.withLock({ entries[path] }),
           known.stamp == stamp, known.context == context {
            return known.value
        }
        let value = compute()
        lock.withLock {
            if entries.count >= limit { entries.removeAll() }
            entries[path] = stamp.map { ($0, context, value) }
        }
        return value
    }
}
