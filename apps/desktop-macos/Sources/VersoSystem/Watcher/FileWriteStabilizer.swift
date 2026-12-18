import Darwin
import Foundation

/// Verifies that a newly detected file is a complete regular file and not mid-copy or mid-scan.
public enum FileWriteStabilizer {
    public struct ProbeSnapshot: Sendable, Equatable {
        public let sizeBytes: Int64
        public let modificationDate: Date
    }

    public static func probeRegularFile(atPath path: String) -> ProbeSnapshot? {
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: path, isDirectory: &isDir), !isDir.boolValue else {
            return nil
        }

        guard let attrs = try? FileManager.default.attributesOfItem(atPath: path),
              let fileType = attrs[.type] as? FileAttributeType,
              fileType == .typeRegular,
              let size = (attrs[.size] as? NSNumber)?.int64Value,
              size > 0,
              let mtime = attrs[.modificationDate] as? Date else {
            return nil
        }

        // Verify the file can be opened for reading without sharing conflict.
        let fd = open(path, O_RDONLY | O_NONBLOCK)
        if fd < 0 {
            return nil
        }
        close(fd)

        return ProbeSnapshot(sizeBytes: size, modificationDate: mtime)
    }

    /// Returns which filenames inside `directoryPath` have stable size & mtime across `windowMilliseconds`.
    public static func partitionStableFiles(
        directoryPath: String,
        candidateFilenames: [String],
        windowMilliseconds: UInt64 = 220
    ) async -> (stable: Set<String>, pendingWrite: Set<String>) {
        guard !candidateFilenames.isEmpty else {
            return ([], [])
        }

        let dirURL = URL(fileURLWithPath: directoryPath, isDirectory: true)
        var firstPass: [String: ProbeSnapshot] = [:]

        for name in candidateFilenames {
            let fullPath = dirURL.appendingPathComponent(name).path
            if let snap = probeRegularFile(atPath: fullPath) {
                firstPass[name] = snap
            }
        }

        if windowMilliseconds > 0 {
            try? await Task.sleep(nanoseconds: windowMilliseconds * 1_000_000)
        }

        var stable: Set<String> = []
        var pending: Set<String> = []

        for name in candidateFilenames {
            let fullPath = dirURL.appendingPathComponent(name).path
            guard let initial = firstPass[name],
                  let second = probeRegularFile(atPath: fullPath) else {
                pending.insert(name)
                continue
            }

            if initial == second {
                stable.insert(name)
            } else {
                pending.insert(name)
            }
        }

        return (stable, pending)
    }
}
