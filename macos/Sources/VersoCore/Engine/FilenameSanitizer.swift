import Foundation

/// Sanitizes user-supplied prefixes and separators so filenames can never contain path separators or traversal sequences.
public enum FilenameSanitizer {
    private static let forbiddenCharacters = CharacterSet(charactersIn: "/\\:\0\n\r\t")

    /// Strips path separators, control characters, and leading dots so a prefix is always a safe single filename component.
    public static func sanitizePrefix(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return "" }

        let cleanedScalars = trimmed.unicodeScalars.filter { !forbiddenCharacters.contains($0) }
        var result = String(String.UnicodeScalarView(cleanedScalars))
            .replacingOccurrences(of: "..", with: "")
            .trimmingCharacters(in: .whitespacesAndNewlines)

        while result.hasPrefix(".") {
            result.removeFirst()
        }

        return result.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Ensures separator never introduces a path component or null byte.
    public static func sanitizeSeparator(_ raw: String) -> String {
        let cleanedScalars = raw.unicodeScalars.filter { !forbiddenCharacters.contains($0) }
        let cleaned = String(String.UnicodeScalarView(cleanedScalars))
        return cleaned.isEmpty ? "-" : cleaned
    }

    /// Rejects dangerous system or home root directories that must never be recursively watched.
    public static func isRestrictedRootPath(_ path: String) -> Bool {
        let standardized = URL(fileURLWithPath: path).standardizedFileURL.path
        let home = URL(fileURLWithPath: NSHomeDirectory()).standardizedFileURL.path
        let restricted: Set<String> = [
            "/",
            "/System",
            "/Applications",
            "/Library",
            "/Users",
            "/Volumes",
            "/private",
            home,
            "\(home)/Library"
        ]
        return restricted.contains(standardized)
    }
}
