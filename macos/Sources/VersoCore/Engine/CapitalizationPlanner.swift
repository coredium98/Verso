import Foundation

public struct PlannedFolderCapitalization: Codable, Sendable, Equatable {
    public let parentPath: String
    public let relativePath: String
    public let originalFolderName: String
    public let capitalizedFolderName: String

    public init(
        parentPath: String,
        relativePath: String,
        originalFolderName: String,
        capitalizedFolderName: String
    ) {
        self.parentPath = parentPath
        self.relativePath = relativePath
        self.originalFolderName = originalFolderName
        self.capitalizedFolderName = capitalizedFolderName
    }
}

public struct PlannedFileCapitalization: Codable, Sendable, Equatable {
    public let directoryPath: String
    public let relativeSubfolderPath: String
    public let originalFilename: String
    public let capitalizedFilename: String

    public init(
        directoryPath: String,
        relativeSubfolderPath: String,
        originalFilename: String,
        capitalizedFilename: String
    ) {
        self.directoryPath = directoryPath
        self.relativeSubfolderPath = relativeSubfolderPath
        self.originalFilename = originalFilename
        self.capitalizedFilename = capitalizedFilename
    }
}

/// Pure planner for capitalizing the first letter of subfolder names and synchronizing matching filenames inside them.
public enum CapitalizationPlanner {
    /// Uppercases only the first character when it is a lowercase letter, preserving the rest of the string verbatim.
    public static func capitalizeFirstLetter(_ value: String) -> String {
        guard let first = value.first, first.isLowercase else {
            return value
        }
        return String(first).uppercased() + value.dropFirst()
    }

    /// Normalizes a subfolder name (trims leading/trailing spaces, collapses duplicate spaces, capitalizes first letter).
    /// Skips hidden names and Finder's in-progress default names ("untitled folder", "dossier sans titre").
    public static func normalizeFolderName(_ value: String) -> String {
        if MediaKind.isHiddenOrTemporary(filename: value) {
            return value
        }
        let lowerTrimmed = value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if lowerTrimmed.isEmpty
            || lowerTrimmed.hasPrefix("untitled folder")
            || lowerTrimmed.hasPrefix("dossier sans titre") {
            return value
        }

        var collapsed = ""
        collapsed.reserveCapacity(value.count)
        var previousWasSpace = false
        for ch in value.trimmingCharacters(in: .whitespacesAndNewlines) {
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
        guard !collapsed.isEmpty else { return value }
        return capitalizeFirstLetter(collapsed)
    }

    /// Plans bottom-up (deepest-first) subfolder capitalizations so parent renames never invalidate child paths.
    public static func planSubfolders(
        rootPath: String,
        relativeSubfolders: [String]
    ) -> [PlannedFolderCapitalization] {
        let rootURL = URL(fileURLWithPath: rootPath, isDirectory: true).standardizedFileURL
        // Sort deepest first so nested folders rename cleanly before their parents.
        let ordered = relativeSubfolders.sorted { lhs, rhs in
            let lhsDepth = lhs.split(separator: "/").count
            let rhsDepth = rhs.split(separator: "/").count
            if lhsDepth != rhsDepth {
                return lhsDepth > rhsDepth
            }
            return lhs.localizedStandardCompare(rhs) == .orderedAscending
        }

        var plans: [PlannedFolderCapitalization] = []
        for rel in ordered {
            let fullURL = rootURL.appendingPathComponent(rel, isDirectory: true)
            let name = fullURL.lastPathComponent
            let capitalized = capitalizeFirstLetter(name)
            guard capitalized != name else { continue }

            plans.append(
                PlannedFolderCapitalization(
                    parentPath: fullURL.deletingLastPathComponent().path,
                    relativePath: rel,
                    originalFolderName: name,
                    capitalizedFolderName: capitalized
                )
            )
        }
        return plans
    }

    /// Plans filename capitalization updates for files inside a subfolder whose prefix matches the folder name (case-insensitively) with wrong casing.
    public static func planMatchingFiles(
        directoryPath: String,
        relativeSubfolderPath: String,
        folderName: String,
        capitalizedFolderName: String,
        filenames: [String]
    ) -> [PlannedFileCapitalization] {
        let sorted = filenames.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        var plans: [PlannedFileCapitalization] = []

        for file in sorted {
            guard !MediaKind.isHiddenOrTemporary(filename: file) else { continue }
            guard file.count >= folderName.count else { continue }

            let prefixEnd = file.index(file.startIndex, offsetBy: folderName.count)
            let filePrefix = String(file[..<prefixEnd])
            guard filePrefix.caseInsensitiveCompare(folderName) == .orderedSame else { continue }

            // Ensure the prefix is followed by a separator, dot, or end-of-stem (not a longer unrelated word).
            if prefixEnd < file.endIndex {
                let nextChar = file[prefixEnd]
                let isBoundary = nextChar == "-" || nextChar == "_" || nextChar == "." || nextChar == " "
                guard isBoundary else { continue }
            }

            let updated = capitalizedFolderName + file[prefixEnd...]
            guard updated != file else { continue }

            plans.append(
                PlannedFileCapitalization(
                    directoryPath: directoryPath,
                    relativeSubfolderPath: relativeSubfolderPath,
                    originalFilename: file,
                    capitalizedFilename: updated
                )
            )
        }

        return plans
    }
}
