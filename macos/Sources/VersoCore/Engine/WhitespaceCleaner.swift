import Foundation

public struct PlannedWhitespaceCleanup: Codable, Sendable, Equatable {
    public let directoryPath: String
    public let originalFilename: String
    public let cleanedFilename: String

    public init(directoryPath: String, originalFilename: String, cleanedFilename: String) {
        self.directoryPath = directoryPath
        self.originalFilename = originalFilename
        self.cleanedFilename = cleanedFilename
    }
}

/// Pure planner that strips leading/trailing spaces and collapses repeated spaces in filenames without risking collisions.
public enum WhitespaceCleaner {
    /// Cleans stray whitespace from a single filename stem (leading, trailing before extension, and duplicate inner spaces).
    public static func cleanFilename(_ filename: String) -> String {
        if MediaKind.isHiddenOrTemporary(filename: filename) {
            return filename
        }

        let ns = filename as NSString
        let ext = ns.pathExtension.trimmingCharacters(in: .whitespaces)
        let rawStem = ext.isEmpty ? filename : ns.deletingPathExtension

        let trimmedStem = rawStem.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedStem.isEmpty else {
            return filename
        }

        // Collapse runs of 2+ spaces inside the stem down to a single space.
        var collapsed = ""
        collapsed.reserveCapacity(trimmedStem.count)
        var previousWasSpace = false
        for ch in trimmedStem {
            if ch == " " || ch == "\t" {
                if !previousWasSpace {
                    collapsed.append(" ")
                    previousWasSpace = true
                }
            } else {
                collapsed.append(ch)
                previousWasSpace = false
            }
        }

        guard !collapsed.isEmpty else {
            return filename
        }

        return ext.isEmpty ? collapsed : "\(collapsed).\(ext)"
    }

    /// Plans collision-safe whitespace cleanups for all regular filenames inside a directory.
    public static func planDirectoryCleanup(
        directoryPath: String,
        filenames: [String]
    ) -> [PlannedWhitespaceCleanup] {
        var occupiedLower = Set(filenames.map { $0.lowercased() })
        let sorted = filenames.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        var planned: [PlannedWhitespaceCleanup] = []

        for name in sorted {
            let cleaned = cleanFilename(name)
            guard cleaned != name else { continue }

            let oldLower = name.lowercased()
            let newLower = cleaned.lowercased()

            // Refuse to overwrite another existing file on case-insensitive APFS.
            if oldLower != newLower && occupiedLower.contains(newLower) {
                continue
            }

            occupiedLower.remove(oldLower)
            occupiedLower.insert(newLower)
            planned.append(
                PlannedWhitespaceCleanup(
                    directoryPath: directoryPath,
                    originalFilename: name,
                    cleanedFilename: cleaned
                )
            )
        }

        return planned
    }
}
