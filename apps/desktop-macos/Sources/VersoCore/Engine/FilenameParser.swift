import Foundation

/// Parses filenames matching `<prefix><separator><positiveInt>.<ext>`.
public struct ParsedSequenceFilename: Sendable, Equatable {
    public let matchedPrefix: String
    public let sequenceNumber: Int
    public let fileExtension: String

    public init(matchedPrefix: String, sequenceNumber: Int, fileExtension: String) {
        self.matchedPrefix = matchedPrefix
        self.sequenceNumber = sequenceNumber
        self.fileExtension = fileExtension
    }
}

public enum FilenameParser {
    /// Attempts to match a filename against a specific prefix and separator (case-insensitive prefix matching for APFS).
    public static func parse(
        filename: String,
        prefix: String,
        separator: String
    ) -> ParsedSequenceFilename? {
        guard !prefix.isEmpty, !separator.isEmpty else {
            return nil
        }

        let nsName = filename as NSString
        let ext = nsName.pathExtension
        // Trim accidental leading spaces on existing filenames (e.g. " Album-12.jpg") so numbering continues cleanly.
        let stem = nsName.deletingPathExtension.trimmingCharacters(in: .whitespaces)

        let expectedHead = prefix + separator
        guard stem.count > expectedHead.count else {
            return nil
        }

        let headIndex = stem.index(stem.startIndex, offsetBy: expectedHead.count)
        let actualHead = String(stem[..<headIndex])
        guard actualHead.caseInsensitiveCompare(expectedHead) == .orderedSame else {
            return nil
        }

        let tail = String(stem[headIndex...])
        guard !tail.isEmpty, tail.allSatisfy(\.isASCIIWholeNumberDigit) else {
            return nil
        }

        guard let value = Int(tail), value > 0 else {
            return nil
        }

        return ParsedSequenceFilename(
            matchedPrefix: prefix,
            sequenceNumber: value,
            fileExtension: ext
        )
    }

    /// Checks whether a filename matches any prefix from a collection.
    public static func parseMatchingAny(
        filename: String,
        prefixes: some Collection<String>,
        separator: String
    ) -> ParsedSequenceFilename? {
        // Sort longest prefix first so `Lot-A` matches before `Lot` when separator is `-`.
        let ordered = prefixes
            .filter { !$0.isEmpty }
            .sorted { $0.count > $1.count }

        for candidate in ordered {
            if let parsed = parse(filename: filename, prefix: candidate, separator: separator) {
                return parsed
            }
        }
        return nil
    }
}

private extension Character {
    var isASCIIWholeNumberDigit: Bool {
        guard let ascii = asciiValue else { return false }
        return ascii >= 48 && ascii <= 57
    }
}
