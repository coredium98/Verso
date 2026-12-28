import Foundation
import VersoMetadata

/// Finds the photos and videos of a folder.
enum MediaFiles {
    static func direct(
        in dirPath: String,
        relativeFolder: String
    ) -> [(path: String, relativeFolder: String)] {
        guard let entries = try? FileManager.default.contentsOfDirectory(atPath: dirPath) else {
            return []
        }
        var results: [(path: String, relativeFolder: String)] = []
        for rawName in entries {
            let displayName = MediaMetadataInspector.extractICloudStubRealName(rawName) ?? rawName
            if MediaKind.isHiddenOrTemporary(filename: displayName) { continue }
            let kind = MediaKind.classify(filename: displayName)
            if kind != .photo && kind != .video { continue }
            let fullPath = URL(fileURLWithPath: dirPath, isDirectory: true)
                .appendingPathComponent(rawName).standardizedFileURL.path
            results.append((fullPath, relativeFolder))
        }
        return results
    }

    static func recursive(
        under targetDirURL: URL,
        rootPath: String
    ) -> [(path: String, relativeFolder: String)] {
        let fm = FileManager.default
        guard let enumerator = fm.enumerator(
            at: targetDirURL,
            includingPropertiesForKeys: [.isRegularFileKey, .isDirectoryKey],
            options: [.skipsPackageDescendants]
        ) else {
            return []
        }

        var items: [(path: String, relativeFolder: String)] = []
        for case let fileURL as URL in enumerator {
            let rawName = fileURL.lastPathComponent
            let stubRealName = MediaMetadataInspector.extractICloudStubRealName(rawName)

            // Skip hidden directories & dot-files EXCEPT legacy `.filename.ext.icloud` placeholders
            if rawName.hasPrefix(".") && stubRealName == nil {
                if (try? fileURL.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true {
                    enumerator.skipDescendants()
                }
                continue
            }

            guard let vals = try? fileURL.resourceValues(forKeys: [.isRegularFileKey]),
                  vals.isRegularFile == true else {
                continue
            }
            let displayName = stubRealName ?? rawName
            if MediaKind.isHiddenOrTemporary(filename: displayName) { continue }
            let kind = MediaKind.classify(filename: displayName)
            if kind != .photo && kind != .video { continue }

            let standardized = fileURL.standardizedFileURL
            let parentDir = standardized.deletingLastPathComponent().path
            let relFolder: String
            if parentDir == rootPath {
                relFolder = ""
            } else if parentDir.hasPrefix(rootPath + "/") {
                relFolder = String(parentDir.dropFirst(rootPath.count + 1))
            } else {
                relFolder = ""
            }
            items.append((standardized.path, relFolder))
        }
        return items
    }

    static func sorted(_ list: [MediaMetadataSummary]) -> [MediaMetadataSummary] {
        list.sorted { lhs, rhs in
            if lhs.relativeFolder != rhs.relativeFolder {
                return lhs.relativeFolder.localizedStandardCompare(rhs.relativeFolder) == .orderedAscending
            }
            return lhs.filename.localizedStandardCompare(rhs.filename) == .orderedAscending
        }
    }
}
