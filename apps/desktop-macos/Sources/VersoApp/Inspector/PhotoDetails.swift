import Foundation
import VersoMetadata

/// What the shared core understands of a typed date.
struct TypedDate: Decodable, Equatable, Sendable {
    enum Precision: String, Decodable, Sendable {
        case exact
        case monthYear
        case year
        case circa
    }

    let precision: Precision
    /// `1978:07:21 12:00:00`.
    let exifDateString: String
    let displayLabel: String

    /// The day, or the first one of a month or a year, for the calendar.
    var day: Date? {
        let parts = exifDateString.prefix(10).split(separator: ":").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return Calendar.current.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    }
}

struct PersonLife: Decodable, Equatable, Identifiable, Sendable {
    let name: String
    let birthYear: Int?
    let deathYear: Int?
    /// The contact that gave the birth.
    var birthContact: String?

    var id: String { name }
}

/// Why a photo cannot have been taken on its date.
struct DateProblem: Decodable, Equatable, Sendable {
    enum Kind: String, Decodable, Sendable {
        case future
        case tooOld
        case unreadable
        case beforeBirth
        case afterDeath
    }

    let kind: Kind
    let person: PersonLife?
}

/// What could fill the empty fields of the chosen photos. The person always checks it first.
struct PhotoSuggestions: Decodable, Equatable, Sendable {
    struct Date: Decodable, Equatable, Sendable {
        enum Source: String, Decodable, Sendable {
            case printed
            case roll
            case filename
            case folder
        }

        let dateText: String
        /// The other way to read an unclear printed date: 5 7 94 is July 5 or May 7.
        let otherDateText: String?
        let displayLabel: String
        /// How it is written in a photo.
        let exifDateString: String?
        let confidence: Int
        let source: Source
        /// What is printed, or the name of the file or of the folder that tells it.
        let evidence: String
        let roll: String?
        let dismissKey: String
    }

    struct Caption: Decodable, Equatable, Sendable {
        let caption: String
        let dismissKey: String
    }

    struct Rotation: Decodable, Equatable, Sendable {
        let filePath: String
        let degrees: Int
        let dismissKey: String
    }

    struct NeighborDate: Decodable, Equatable, Sendable {
        let dateText: String
        let displayLabel: String
    }

    struct NeighborPlace: Decodable, Equatable, Sendable {
        let place: PlaceSuggestion
    }

    var date: Date?
    var textOnBack: Caption?
    var caption: Caption?
    var rotation: Rotation?
    var dateProblem: DateProblem?
    /// To answer that the date is right.
    var dateProblemKey: String?
    /// The photos just before and after in the folder.
    var neighborDate: NeighborDate?
    var neighborPlace: NeighborPlace?
    /// Everyone on the photo, with a name or not. Nothing before the core answers.
    var faces: [FaceRegion]?
}

/// When a photo without a date was probably taken, and the photos that say so.
struct DateEstimate: Decodable, Equatable, Sendable {
    struct Period: Decodable, Equatable, Sendable {
        let earliestYear: Int
        let latestYear: Int
        let bestYear: Int
        /// The day of the same event, when a photo of the same scene has one.
        let eventDateISO: String?
    }

    struct Proof: Decodable, Equatable, Identifiable, Sendable {
        let filePath: String
        let modifiedAtUnixMs: Int64
        let year: Int
        let isPrinted: Bool

        var id: String { filePath }
    }

    struct Clue: Decodable, Equatable, Identifiable, Sendable {
        enum Kind: String, Decodable, Sendable {
            case event
            case scene
            case people
            case face
            case folder
            /// The same precise place, in other folders. It never changes the period.
            case place
            case print
            case birth
            case death
            /// Someone in another photo of the event.
            case eventBirth
            case eventDeath
        }

        let kind: Kind
        let names: [String]
        let firstYear: Int
        let lastYear: Int
        let photoCount: Int
        /// False when this clue points to another period than the others.
        let agrees: Bool
        let proofs: [Proof]

        var id: String { "\(kind.rawValue):\(names.joined(separator: ","))" }
    }

    /// Something clear in the photo that belongs to a time of the year.
    enum Sign: String, Decodable, Sendable {
        case christmas
        case halloween
        case snow
        case snowNovemberToApril
        case snowMayToOctober
    }

    let filePath: String
    /// `nil` when the clues are missing or too vague.
    let period: Period?
    let clues: [Clue]
    /// The people of the photo, then the others of its event.
    let people: [PersonLife]
    let signs: [Sign]

    var isEmpty: Bool { period == nil && clues.isEmpty && people.isEmpty && signs.isEmpty }
    /// When the person does not want it anymore.
    var dismissKey: String { "pred_era:\(filePath)" }
}

/// The birth years that contacts give to someone. The person who uses Verso confirms one.
struct BirthProposals: Decodable, Sendable {
    struct Choice: Decodable, Equatable, Sendable {
        let year: Int
        let contact: String
    }

    struct Person: Decodable, Equatable, Sendable {
        let name: String
        let choices: [Choice]
        /// The year of the oldest photo of this person, when it is before one of these births.
        let photoYear: Int?
    }

    let people: [Person]
}

/// The place that the other photos of an event have.
struct EventPlace: Decodable, Equatable, Sendable {
    struct Choice: Decodable, Equatable, Sendable {
        let sublocation: String?
        let city: String?
        let state: String?
        let country: String?
        let gps: GPSCoordinate?
        let photoCount: Int

        /// What to write in the photos that receive this place.
        var patch: MediaMetadataPatch { DraftFields(place: DraftPlace(suggestion)).patch ?? MediaMetadataPatch() }

        /// The place, as if it came from the list.
        var suggestion: PlaceSuggestion {
            let names = [sublocation, city, state, country].compactMap { $0 }.filter { !$0.isEmpty }
            let position = gps.map { String(format: "%.4f, %.4f", $0.latitude, $0.longitude) }
            let label = names.isEmpty ? position ?? "" : names.joined(separator: ", ")
            return PlaceSuggestion(
                id: "photo:\(label)", label: label, city: city ?? "", state: state ?? "", country: country ?? "",
                sublocation: sublocation, latitude: gps?.latitude, longitude: gps?.longitude, source: .photo
            )
        }
    }

    struct Place: Decodable, Equatable, Sendable {
        let choices: [Choice]
        /// False when the photos were taken at different places: the person chooses.
        let isSure: Bool
    }

    let isConfirmed: Bool
    let place: Place
}

/// What a person says about a photo, sorted into its fields.
struct SortedStory: Decodable, Sendable {
    let storyText: String
    let dateText: String?
    /// The place that was said, when Verso knows its town.
    let place: PlaceSuggestion?
    let placeText: String?
    /// Also the people that the photo already had.
    let people: [String]
    /// The caption that the photo already had, with what the story adds.
    let completedCaption: String?

    var draftPlace: DraftPlace? { place.map { DraftPlace($0) } ?? placeText.map { DraftPlace(query: $0) } }
}

/// What a story says about details that the photo already had: the person decides.
struct StoryChoices: Equatable {
    var story = ""
    /// The caption from before, once the story completed it.
    var caption: String?
    var date: String?
    var place: DraftPlace?

    var isEmpty: Bool { caption == nil && date == nil && place == nil }
}

/// Photos of the same scene that miss what was just saved.
struct SimilarScene: Equatable {
    struct Match: Decodable, Equatable, Sendable {
        let filePath: String
        let hasDate: Bool
        let hasPlace: Bool
    }

    struct Answer: Decodable, Sendable {
        let matches: [Match]
    }

    /// The folder where they were found.
    let ruleID: String
    let subfolder: String?
    /// The date for the photos without one, and the place for those without one.
    let edits: [PhotoEdit]
    let label: String
    var filePaths: [String] { Set(edits.flatMap(\.paths)).sorted() }
}

/// What several photos say about the same detail.
enum SharedValue: Equatable {
    case missing
    case value(String)
    /// Some have another value, or none. `count` have one.
    case mixed(count: Int, of: Int)

    /// The value that all the photos have, or nothing.
    var only: String {
        if case let .value(value) = self { value } else { "" }
    }

    init(_ values: [String?]) {
        let present = values.compactMap { $0 }.filter { !$0.isEmpty }
        if present.isEmpty {
            self = .missing
        } else if present.count == values.count, Set(present).count == 1 {
            self = .value(present[0])
        } else {
            self = .mixed(count: present.count, of: values.count)
        }
    }
}

extension MediaMetadataSummary {
    var hasDate: Bool { captureDateRaw?.trimmingCharacters(in: .whitespaces).isEmpty == false }
    var hasPlace: Bool {
        gps != nil || [sublocation, city, state, country].contains { $0?.isEmpty == false }
    }
    /// A picture on the disk of this Mac, which can be read and changed.
    var isLocalPhoto: Bool { mediaKind == .photo && !isCloudEvicted }
}
