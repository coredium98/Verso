import Foundation

/// A detail that photos can miss, or have wrong.
enum PhotoGap: String, Codable, Sendable {
    case impossibleDate
    case missingPeople
    case missingDate
    case missingPlace
    case missingStory
}

/// A part of a folder that is opened from its overview. The core knows which photos it has.
enum FolderPart: Equatable, Sendable {
    case person(String)
    case year(Int)
    case decade(Int)
    case place(String)
    case gap(PhotoGap)
    /// A point of the map.
    case spot(name: String, paths: [String])

    struct Slice: Encodable, Equatable, Sendable {
        let kind: String
        var name: String?
        var year: Int?
        var decade: Int?
        var place: String?
        var gap: PhotoGap?
    }

    var slice: Slice? {
        switch self {
        case let .person(name): Slice(kind: "person", name: name)
        case let .year(year): Slice(kind: "year", year: year)
        case let .decade(decade): Slice(kind: "decade", decade: decade)
        case let .place(place): Slice(kind: "place", place: place)
        case let .gap(gap): Slice(kind: "gap", gap: gap)
        case .spot: nil
        }
    }

    var among: [String]? {
        if case let .spot(_, paths) = self { paths } else { nil }
    }

    func title(_ text: AppText) -> String {
        switch self {
        case let .person(name), let .place(name), let .spot(name, _): name
        case let .year(year): String(year)
        case let .decade(decade): text.decade(decade)
        case let .gap(gap): text.gap(gap)
        }
    }
}
