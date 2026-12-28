import CoreServices
import Foundation

/// Lightweight macOS FSEvents wrapper watching multiple directory trees with zero idle CPU usage.
public final class DirectoryTreeWatcher: @unchecked Sendable {
    private final class CallbackBox: Sendable {
        let onEvents: @Sendable ([(path: String, flags: FSEventStreamEventFlags)]) -> Void
        init(onEvents: @Sendable @escaping ([(path: String, flags: FSEventStreamEventFlags)]) -> Void) {
            self.onEvents = onEvents
        }
    }

    private let queue = DispatchQueue(label: "io.github.coredium98.Verso.FSEvents", qos: .utility)
    private let lock = NSLock()
    private var stream: FSEventStreamRef?
    private var callbackBox: CallbackBox?
    private var watchedRoots: [String] = []
    private let latencySeconds: CFTimeInterval

    public init(latencySeconds: CFTimeInterval = 0.35) {
        self.latencySeconds = latencySeconds
    }

    deinit {
        stop()
    }

    static let lostEventsFlag = FSEventStreamEventFlags(kFSEventStreamEventFlagMustScanSubDirs)

    /// Tags, colors, permissions and similar changes never affect names or numbering.
    static func concernsFolderContent(_ flags: FSEventStreamEventFlags) -> Bool {
        let attributesOnly = FSEventStreamEventFlags(
            kFSEventStreamEventFlagItemXattrMod
                | kFSEventStreamEventFlagItemFinderInfoMod
                | kFSEventStreamEventFlagItemChangeOwner
                | kFSEventStreamEventFlagItemInodeMetaMod
        )
        let content = FSEventStreamEventFlags(
            kFSEventStreamEventFlagItemCreated
                | kFSEventStreamEventFlagItemRemoved
                | kFSEventStreamEventFlagItemRenamed
                | kFSEventStreamEventFlagItemModified
        )
        return flags & attributesOnly == 0 || flags & (content | lostEventsFlag) != 0
    }

    public func updateWatchedRoots(
        _ roots: [String],
        onDirectoriesChanged: @Sendable @escaping (Set<String>) -> Void
    ) {
        let normalized = Array(
            Set(
                roots
                    .map { URL(fileURLWithPath: $0).standardizedFileURL.path }
                    .filter { FileManager.default.fileExists(atPath: $0) }
            )
        ).sorted()

        lock.lock()
        defer { lock.unlock() }

        tearDownLocked()
        watchedRoots = normalized

        guard !normalized.isEmpty else {
            return
        }

        let box = CallbackBox { events in
            var directories = Set<String>()
            var isDir: ObjCBool = false

            for event in events where Self.concernsFolderContent(event.flags) {
                let standardized = URL(fileURLWithPath: event.path).standardizedFileURL.path
                if event.flags & Self.lostEventsFlag != 0 {
                    // The system grouped or dropped events: anything below may have changed.
                    for subfolder in FileSystemRenamer.discoverSubfolders(in: standardized, includeNested: true) {
                        directories.insert("\(standardized)/\(subfolder)")
                    }
                }
                if FileManager.default.fileExists(atPath: standardized, isDirectory: &isDir) {
                    if isDir.boolValue {
                        directories.insert(standardized)
                    } else {
                        let parent = URL(fileURLWithPath: standardized).deletingLastPathComponent().path
                        directories.insert(parent)
                    }
                } else {
                    let parent = URL(fileURLWithPath: standardized).deletingLastPathComponent().path
                    if FileManager.default.fileExists(atPath: parent) {
                        directories.insert(parent)
                    }
                }
            }

            if !directories.isEmpty {
                onDirectoriesChanged(directories)
            }
        }
        callbackBox = box

        var context = FSEventStreamContext(
            version: 0,
            info: Unmanaged.passUnretained(box).toOpaque(),
            retain: nil,
            release: nil,
            copyDescription: nil
        )

        let cfPaths = normalized as CFArray
        let flags = FSEventStreamCreateFlags(
            kFSEventStreamCreateFlagUseCFTypes
                | kFSEventStreamCreateFlagFileEvents
                | kFSEventStreamCreateFlagNoDefer
        )

        let callback: FSEventStreamCallback = { _, clientCallBackInfo, count, eventPathsPointer, flags, _ in
            guard let clientCallBackInfo else { return }
            let box = Unmanaged<CallbackBox>.fromOpaque(clientCallBackInfo).takeUnretainedValue()
            let cfArray = Unmanaged<CFArray>.fromOpaque(eventPathsPointer).takeUnretainedValue()
            if let paths = cfArray as? [String], !paths.isEmpty {
                box.onEvents(Array(zip(paths, UnsafeBufferPointer(start: flags, count: count))))
            }
        }

        guard let createdStream = FSEventStreamCreate(
            kCFAllocatorDefault,
            callback,
            &context,
            cfPaths,
            FSEventStreamEventId(kFSEventStreamEventIdSinceNow),
            latencySeconds,
            flags
        ) else {
            return
        }

        FSEventStreamSetDispatchQueue(createdStream, queue)
        FSEventStreamStart(createdStream)
        stream = createdStream
    }

    public func stop() {
        lock.lock()
        defer { lock.unlock() }
        tearDownLocked()
    }

    private func tearDownLocked() {
        if let existing = stream {
            FSEventStreamStop(existing)
            FSEventStreamSetDispatchQueue(existing, nil)
            FSEventStreamInvalidate(existing)
            FSEventStreamRelease(existing)
            stream = nil
        }
        callbackBox = nil
        watchedRoots = []
    }
}
