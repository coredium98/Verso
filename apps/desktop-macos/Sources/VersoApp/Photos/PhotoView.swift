import Foundation

/// The photos that a filter keeps. The shared core knows what each one means.
enum PhotoFilter: String, Codable, CaseIterable, Sendable {
    case all
    case missingDate
    case missingPlace
    case incomplete
    case favorites
}

enum PhotoSort: String, Codable, CaseIterable, Sendable {
    case name
    case date
    case place
    case people
    case rating
    case size
    case modified
}

/// A detail that the person chose in the suggestions, such as a place.
struct SearchToken: Codable, Hashable, Sendable {
    enum Kind: String, Codable, Sendable {
        case person
        case place
        case year
        case month
    }

    let kind: Kind
    let value: String
}

/// What the person looks for. A smart album keeps it.
struct PhotoSearch: Codable, Equatable, Sendable {
    var text = ""
    var tokens: [SearchToken] = []
    var filter = PhotoFilter.all

    var hasWords: Bool { !tokens.isEmpty || !text.trimmingCharacters(in: .whitespaces).isEmpty }
    var isActive: Bool { hasWords || filter != .all }
}

struct SearchSuggestion: Decodable, Hashable, Sendable {
    let kind: SearchToken.Kind
    let value: String
    let label: String
    /// The photos of the folder that have it.
    let count: Int

    var token: SearchToken { SearchToken(kind: kind, value: value) }
}

struct PhotoViewRequest: Encodable, Equatable, Sendable {
    let ruleID: String
    let relativeSubfolderPath: String?
    let search: PhotoSearch
    let sort: PhotoSort
    let isDescending: Bool
    let groupsFolders: Bool
    /// Only a part of the folder.
    var slice: FolderPart.Slice?
    var among: [String]?
    /// Only the files that have no number yet.
    var onlyUnnumbered = false
}

/// The photos to show and their order. The shared core decides, for the Mac and for Windows.
struct PhotoView: Decodable, Sendable {
    struct Section: Decodable, Equatable, Sendable {
        /// Empty for the photos at the top of the folder, and when nothing is grouped.
        let folder: String
        var filePaths: [String]
    }

    struct Counts: Decodable, Equatable, Sendable {
        var all = 0
        var missingDate = 0
        var missingPlace = 0
        var incomplete = 0
        var favorites = 0

        subscript(filter: PhotoFilter) -> Int {
            switch filter {
            case .all: all
            case .missingDate: missingDate
            case .missingPlace: missingPlace
            case .incomplete: incomplete
            case .favorites: favorites
            }
        }
    }

    var sections: [Section] = []
    var counts = Counts()
    var suggestions: [SearchSuggestion] = []
}

/// What the photos need to know about the folders and the albums.
struct LibraryContents: Decodable, Equatable, Sendable {
    struct Subfolder: Decodable, Equatable, Sendable {
        let relativePath: String
        let filesKey: String?
    }

    struct Folder: Decodable, Equatable, Sendable {
        let id: String
        let targetMode: String
        /// macOS does not let Verso read it.
        let needsPermission: Bool?
        /// The photos at the top of the folder that wait for a subfolder.
        let rootInboxCount: Int?
        let rootStayingCount: Int?
        /// Changes with the files.
        let filesKey: String?
        let discoveredSubfolders: [Subfolder]
    }

    struct Album: Decodable, Equatable, Sendable {
        let id: String
        let filesKey: String?
        /// For an album that looks for its photos itself.
        let search: PhotoSearch?
    }

    struct Rename: Decodable, Equatable, Sendable {
        let id: String
        /// Only when the file left its folder.
        let originalDirectory: String?
        let originalFilename: String
        let destinationPath: String

        var originalPath: String {
            let folder = originalDirectory ?? (destinationPath as NSString).deletingLastPathComponent
            return (folder as NSString).appendingPathComponent(originalFilename)
        }
    }

    let rules: [Folder]
    let albums: [Album]
    let recentActivity: [Rename]
}
