import CVersoCore
import Foundation

/// What a file is, from its name. The shared core knows the extensions.
public enum MediaKind: String, Codable, Sendable, CaseIterable {
    case photo
    case video
    case other

    public static func classify(filename: String) -> MediaKind {
        switch verso_media_kind(filename) {
        case 1: .photo
        case 2: .video
        default: .other
        }
    }
}
