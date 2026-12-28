import Foundation
import VersoCore

public struct RenameExecutionFailure: Sendable, Equatable {
    public let planned: PlannedRename
    public let code: RenameFailureCode
    public let detail: String

    public init(planned: PlannedRename, code: RenameFailureCode, detail: String) {
        self.planned = planned
        self.code = code
        self.detail = detail
    }
}

public struct RenameExecutionBatchResult: Sendable, Equatable {
    public let completed: [RenameRecord]
    public let failures: [RenameExecutionFailure]

    public init(completed: [RenameRecord], failures: [RenameExecutionFailure]) {
        self.completed = completed
        self.failures = failures
    }
}

public enum FileSystemRenamer {
    /// Atomically executes planned renames inside their directory, refusing to overwrite any existing destination.
    public static func execute(_ renames: [PlannedRename], now: Date = Date()) -> RenameExecutionBatchResult {
        var completed: [RenameRecord] = []
        var failures: [RenameExecutionFailure] = []
        let fm = FileManager.default

        for item in renames {
            let dirURL = URL(fileURLWithPath: item.directoryPath, isDirectory: true)
            let sourceURL = dirURL.appendingPathComponent(item.originalFilename)
            let destURL = dirURL.appendingPathComponent(item.newFilename)

            guard fm.fileExists(atPath: sourceURL.path) else {
                failures.append(
                    RenameExecutionFailure(
                        planned: item,
                        code: .sourceMissing,
                        detail: "Source file disappeared before rename"
                    )
                )
                continue
            }

            if fm.fileExists(atPath: destURL.path) {
                failures.append(
                    RenameExecutionFailure(
                        planned: item,
                        code: .destinationCollision,
                        detail: "Destination path already exists"
                    )
                )
                continue
            }

            do {
                try fm.moveItem(at: sourceURL, to: destURL)
                completed.append(
                    RenameRecord(
                        ruleID: item.ruleID,
                        directoryPath: item.directoryPath,
                        originalFilename: item.originalFilename,
                        newFilename: item.newFilename,
                        appliedPrefix: item.appliedPrefix,
                        sequenceNumber: item.sequenceNumber,
                        timestamp: now
                    )
                )
            } catch {
                failures.append(
                    RenameExecutionFailure(
                        planned: item,
                        code: .fileSystemMoveError,
                        detail: error.localizedDescription
                    )
                )
            }
        }

        return RenameExecutionBatchResult(completed: completed, failures: failures)
    }

    /// Returns false when macOS TCC / filesystem permissions block reading `directoryPath`.
    public static func isDirectoryReadable(_ directoryPath: String) -> Bool {
        let dirURL = URL(fileURLWithPath: directoryPath, isDirectory: true)
        do {
            _ = try FileManager.default.contentsOfDirectory(atPath: dirURL.path)
            return true
        } catch {
            return false
        }
    }

    /// Lists non-directory, non-symlink regular filenames directly inside `directoryPath`.
    public static func listDirectRegularFilenames(in directoryPath: String) -> [String] {
        let dirURL = URL(fileURLWithPath: directoryPath, isDirectory: true)
        guard let entries = try? FileManager.default.contentsOfDirectory(
            at: dirURL,
            includingPropertiesForKeys: [.isRegularFileKey, .isDirectoryKey, .isSymbolicLinkKey],
            options: []
        ) else {
            return []
        }

        var result: [String] = []
        for url in entries {
            let values = try? url.resourceValues(forKeys: [.isRegularFileKey, .isDirectoryKey, .isSymbolicLinkKey])
            if values?.isDirectory == true || values?.isSymbolicLink == true {
                continue
            }
            if values?.isRegularFile == true {
                result.append(url.lastPathComponent)
            }
        }
        return result
    }

    private static let ignoredSubfolderNames: Set<String> = [
        ".git", "node_modules", ".build", "DerivedData", ".swiftpm", "__pycache__", ".venv"
    ]

    private static let childFolders = DirectoryCache<Bool, [String]>()

    private static func listChildFolders(of directory: URL) -> [String] {
        let keys: [URLResourceKey] = [.isDirectoryKey, .isSymbolicLinkKey, .isPackageKey]
        let entries = try? FileManager.default.contentsOfDirectory(
            at: directory,
            includingPropertiesForKeys: keys,
            options: [.skipsHiddenFiles]
        )
        return (entries ?? [])
            .filter { url in
                guard let values = try? url.resourceValues(forKeys: Set(keys)) else { return false }
                return values.isDirectory == true && values.isSymbolicLink != true && values.isPackage != true
                    && !ignoredSubfolderNames.contains(url.lastPathComponent)
            }
            .map(\.lastPathComponent)
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }

    /// Discovers relative subfolder paths inside `rootPath`, skipping VCS/build directories and capping at `maxCount`.
    public static func discoverSubfolders(
        in rootPath: String,
        includeNested: Bool,
        maxCount: Int = 500
    ) -> [String] {
        let rootURL = URL(fileURLWithPath: rootPath, isDirectory: true).standardizedFileURL
        guard FileManager.default.fileExists(atPath: rootURL.path) else {
            return []
        }

        if !includeNested {
            guard let items = try? FileManager.default.contentsOfDirectory(
                at: rootURL,
                includingPropertiesForKeys: [.isDirectoryKey, .isSymbolicLinkKey],
                options: [.skipsHiddenFiles]
            ) else {
                return []
            }
            return items
                .filter { url in
                    let vals = try? url.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey])
                    return vals?.isDirectory == true
                        && vals?.isSymbolicLink != true
                        && !ignoredSubfolderNames.contains(url.lastPathComponent)
                }
                .map(\.lastPathComponent)
                .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
                .prefix(maxCount)
                .map { $0 }
        }

        // Only folders that changed since the last call are listed again, so a large library costs one
        // check per folder instead of one per photo.
        var relativePaths: [String] = []
        var pending = [""]
        while let parent = pending.popLast(), relativePaths.count < maxCount {
            let parentURL = parent.isEmpty ? rootURL : rootURL.appendingPathComponent(parent, isDirectory: true)
            let children = childFolders.value(for: parentURL.path, context: true) { listChildFolders(of: parentURL) }
                .map { parent.isEmpty ? $0 : "\(parent)/\($0)" }
            relativePaths += children.prefix(maxCount - relativePaths.count)
            pending += children.reversed()
        }

        return relativePaths.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }
}
