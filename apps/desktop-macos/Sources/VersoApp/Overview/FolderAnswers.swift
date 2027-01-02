import Foundation
import VersoMetadata

/// A photo, or a face in it, that stands for others.
struct Portrait: Decodable, Equatable, Sendable {
    let filePath: String
    let faceRegion: FaceRegion?
}

/// What a folder holds: who, when, where, and how many photos say it.
struct FolderSummary: Decodable, Equatable, Sendable {
    struct Period: Decodable, Equatable, Identifiable, Sendable {
        /// A year, or the first one of a decade.
        let year: Int
        let photoCount: Int
        var id: Int { year }
    }

    struct Place: Decodable, Equatable, Identifiable, Sendable {
        let place: String
        let photoCount: Int
        var id: String { place }
    }

    struct Person: Decodable, Equatable, Identifiable, Sendable {
        let name: String
        let photoCount: Int
        let portrait: Portrait
        var id: String { name }
    }

    struct Spot: Decodable, Equatable, Identifiable, Sendable {
        let label: String
        let latitude: Double
        let longitude: Double
        let filePaths: [String]
        var id: String { "\(latitude),\(longitude)" }

        /// The position, when the place has no name.
        var name: String { label.isEmpty ? String(format: "%.2f, %.2f", latitude, longitude) : label }
    }

    let photoCount: Int
    let withDate: Int
    let withPlace: Int
    let withPeople: Int
    let withStory: Int
    let years: [Period]
    let decades: [Period]
    let places: [Place]
    let people: [Person]
    let map: [Spot]
}

/// What a folder asks from the person. The core finds it, orders it and counts it.
struct FolderTodo: Decodable {
    enum Kind: String, Codable, Sendable {
        case impossibleDate
        case printedDates
        case keyPhotos
        case sameEvents
        case faces
        case births
        case suggestions
        case retouches
        case cameraNames
    }

    struct Row: Decodable, Equatable, Identifiable {
        let kind: Kind
        /// Each photo counts once.
        let photoCount: Int
        let picture: Portrait
        /// It is shown before the person asks for all the rows.
        let isFirst: Bool
        var id: Kind { kind }
    }

    struct ContactWithoutYear: Decodable, Equatable {
        let name: String
        let contact: String
    }

    struct Births: Decodable {
        let withoutYear: [ContactWithoutYear]
        let people: [BirthProposals.Person]
        /// The others, whose birth no contact tells.
        let unknown: [String]
        /// More could be found if Verso could read the contacts of the Mac.
        let canAsk: Bool
    }

    struct Suggestions: Decodable {
        let dates: [DateGroup]
        let places: [PlaceGroup]
        let captions: [Caption]
    }

    struct DateGroup: Decodable, Identifiable {
        let groupID: String
        let title: String
        let otherRoll: String?
        let date: PhotoSuggestions.Date
        let isSafe: Bool
        let filePaths: [String]
        let dismissKeys: [String]
        var id: String { groupID }

        var edit: PhotoEdit { PhotoEdit(patch: MediaMetadataPatch(exifDateString: date.exifDateString), paths: filePaths) }
    }

    struct PlaceGroup: Decodable, Identifiable {
        let groupID: String
        let roll: String
        let place: EventPlace.Choice
        /// The photo that has it.
        let evidence: String
        let confidence: Int
        let isSafe: Bool
        let filePaths: [String]
        let dismissKeys: [String]
        var id: String { groupID }

        var edit: PhotoEdit { PhotoEdit(patch: place.patch, paths: filePaths) }
    }

    struct Caption: Decodable, Identifiable {
        let filePath: String
        let caption: String
        let isSafe: Bool
        let dismissKey: String
        var id: String { dismissKey }

        var edit: PhotoEdit { PhotoEdit(patch: MediaMetadataPatch(caption: caption), paths: [filePath]) }
    }

    struct Rotation: Decodable, Identifiable {
        /// Clockwise.
        let degrees: Int
        let filePaths: [String]
        var id: Int { degrees }
    }

    /// Photos that still have the name that a camera gave.
    struct CameraNames: Decodable {
        let filePaths: [String]
        let samples: [FolderTidy.Renamed]
        let dismissKey: String
    }

    struct Faded: Decodable {
        let filePath: String
        let cast: String
    }

    let rows: [Row]
    let printedDates: [PrintedDatesFolder]
    /// The folders where the person already answered.
    let answeredPrintedDates: [PrintedDatesFolder]
    let keyPhotos: [KeyPhoto]
    let events: [PhotoEvent]
    let faces: [FaceGroup]
    let births: Births
    let suggestions: Suggestions
    let safeCount: Int
    let rotations: [Rotation]
    let faded: [Faded]
    let duplicateGroups: [DuplicateGroup]
    let cameraNames: CameraNames
}

/// Photos that seem to come from the same moment.
struct PhotoEvent: Decodable, Identifiable {
    enum Clue: String, Decodable {
        case scene
        case clothes
        case print
        case date
        case neighbors
    }

    struct Place: Decodable {
        let choices: [EventPlace.Choice]
        let isSure: Bool
        /// The photos without a place.
        let missing: [String]
    }

    /// The name that its album would have. Empty when nothing tells when or where.
    let name: String?
    let groupID: String
    let filePaths: [String]
    let clues: [Clue]
    /// The person already said that it is one event.
    let isConfirmed: Bool
    let place: Place?
    var id: String { groupID }
}

/// What the chosen photos of an event can give to the others.
struct SharedDetails: Decodable {
    struct SharedDate: Decodable {
        let displayLabel: String
        let exifDateString: String
        let missing: [String]
    }

    let name: String
    let date: SharedDate?
    let place: PhotoEvent.Place?
}

/// A photo to date or to locate first: its event can then receive the answer.
struct KeyPhoto: Decodable, Identifiable {
    let filePath: String
    let event: PhotoEvent
    let missesDate: Bool
    let missesPlace: Bool

    /// What is asked. An answer or an undo changes it.
    var id: String { shownID ?? "\(event.groupID)::\(missesDate)::\(missesPlace)" }
    /// The name under which it is already on the screen.
    fileprivate(set) var shownID: String?

    /// The same question about the same event, even when more of its photos are known.
    func asksTheSame(as other: KeyPhoto) -> Bool {
        missesDate == other.missesDate && missesPlace == other.missesPlace
            && !Set(event.filePaths).isDisjoint(with: other.event.filePaths)
    }

    func shown(as other: KeyPhoto) -> KeyPhoto {
        var copy = self
        copy.shownID = other.id
        return copy
    }
}

/// The dates printed on the photos of a folder. The person says once if they can be trusted.
struct PrintedDatesFolder: Decodable, Identifiable {
    enum Trust: String, Codable, Sendable {
        case yes
        case no
        case oneByOne
    }

    enum Order: String, Codable, Sendable {
        case unknown
        case dayFirst
        case monthFirst
        /// Two cameras.
        case mixed
    }

    struct Doubt: Decodable, Hashable {
        enum Kind: String, Decodable {
            case twoReadings
            case beforeBirth
            case afterDeath
            case alone
        }

        let kind: Kind
        let name: String?
        let year: Int?
    }

    struct Day: Decodable, Identifiable {
        /// Two when the day and the month can be exchanged.
        let datesISO: [String]
        /// As it is on the photos.
        let printed: [String]
        let filePaths: [String]
        let doubts: [Doubt]
        var id: String { datesISO.joined(separator: "/") }
    }

    let folderPath: String
    let relativeFolder: String
    let trust: Trust?
    let order: Order
    /// Only the person can say what comes first, the day or the month.
    let asksOrder: Bool
    let photoCount: Int
    let days: [Day]
    var id: String { folderPath }

    /// The order that the person already gave. A new answer keeps it.
    var knownOrder: Order? { asksOrder && (order == .dayFirst || order == .monthFirst) ? order : nil }
}

/// What a person wrote in a photo.
struct WrittenDetail: Codable, Hashable, Sendable {
    enum Kind: String, Codable {
        case date, place, person, caption, stars
        /// The text is the name of the photo.
        case voice
    }

    let kind: Kind
    let text: String
}

/// Files that show the same picture.
struct DuplicateGroup: Decodable, Identifiable {
    struct Member: Decodable, Identifiable {
        let filePath: String
        let filename: String
        let relativeFolder: String
        let fileSizeBytes: Int64
        let pixelWidth: Int?
        let pixelHeight: Int?
        let modifiedAtUnixMs: Int64
        let isRecommendedMaster: Bool
        /// Clearly sharper than the other large copies.
        let isSharpest: Bool
        let details: [WrittenDetail]
        var id: String { filePath }
    }

    let groupID: String
    let members: [Member]
    var id: String { groupID }
}

/// The copies of one photo. The first one of `keep` receives what the others say.
struct CopiesToMerge: Encodable, Hashable, Sendable {
    let keep: [String]
    let leave: [String]
    /// What is right, where the copies contradict each other.
    let answers: [WrittenDetail]

    /// The same photos kept and left, whatever the answers.
    var withoutAnswers: Self { Self(keep: keep, leave: leave, answers: []) }
}

/// What a merge would do.
struct MergePlan: Decodable, Sendable {
    let added: [WrittenDetail]
    /// What nothing can keep.
    let lost: [WrittenDetail]
    /// One detail of each list is right, and only the person knows which one.
    let questions: [[WrittenDetail]]
    /// The names of the photos that could not be read. Their group cannot be merged.
    let unread: [String]
    /// A photo that leaves may not be a copy: something moved, or it was taken at another moment.
    let mayDiffer: Bool
    /// Each photo that leaves has the same picture as one that stays, point for point.
    let isExact: Bool
    let isReady: Bool
}
