import Foundation

/// Classification of files supported by Verso rules.
public enum MediaKind: String, Codable, Sendable, CaseIterable {
    case photo
    case video
    case other

    public static let photoExtensions: Set<String> = [
        "jpg", "jpeg", "png", "heic", "heif", "tif", "tiff",
        "webp", "gif", "bmp", "dng", "raw", "cr2", "cr3",
        "nef", "arw", "orf", "raf", "rw2", "pef", "avif", "jxl"
    ]

    public static let videoExtensions: Set<String> = [
        "mov", "mp4", "m4v", "avi", "mkv", "webm", "mts", "m2ts", "3gp", "mpg", "mpeg"
    ]

    public static let temporaryExtensions: Set<String> = [
        "tmp", "temp", "part", "partial", "download", "crdownload", "opdownload", "swp", "lock"
    ]

    public static func classify(filename: String) -> MediaKind {
        let ext = URL(fileURLWithPath: filename).pathExtension.lowercased()
        if photoExtensions.contains(ext) {
            return .photo
        }
        if videoExtensions.contains(ext) {
            return .video
        }
        return .other
    }

    public static func isHiddenOrTemporary(filename: String) -> Bool {
        if filename.isEmpty || filename.hasPrefix(".") || filename.hasPrefix("~$") {
            return true
        }
        let lowered = filename.lowercased()
        if lowered == "thumbs.db" || lowered == "desktop.ini" {
            return true
        }
        let ext = URL(fileURLWithPath: filename).pathExtension.lowercased()
        return temporaryExtensions.contains(ext)
    }
}
