import Foundation
import VersoMetadata

/// How the details of a photo are written on the screen.
struct PhotoDescription {
    let photo: MediaMetadataSummary
    let text: AppText

    /// The other apps only know stars, so a favorite is a photo with all of them.
    static let mostStars = 5

    var stars: Int { photo.rating ?? 0 }
    var isFavorite: Bool { stars == Self.mostStars }

    /// `nil` without a date. A date that is not a day of the calendar stays as it is written.
    var date: String? {
        guard let raw = photo.captureDateRaw?.trimmingCharacters(in: .whitespaces), !raw.isEmpty else { return nil }
        return text.day(raw)
    }

    /// The place, or the position when the place has no name.
    var place: String? {
        let names = [photo.sublocation, photo.city, photo.state, photo.country]
            .compactMap { $0?.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
        if !names.isEmpty { return names.joined(separator: ", ") }
        return photo.gps.map { String(format: "%.4f, %.4f", $0.latitude, $0.longitude) }
    }

    /// The most precise name, for a narrow line.
    var shortPlace: String? {
        [photo.sublocation, photo.city].compactMap { $0 }.first { !$0.isEmpty } ?? place
    }

    var people: String {
        var names: [String] = []
        for name in photo.people + photo.faceRegions.map(\.name) where !name.isEmpty && !names.contains(name) {
            names.append(name)
        }
        return names.joined(separator: ", ")
    }

    /// Everything that the picture and its marks show, for VoiceOver.
    var spoken: String {
        [
            photo.filename,
            photo.mediaKind == .video ? text.video : nil,
            date ?? text.noDate,
            place,
            people.isEmpty ? nil : people,
            isFavorite ? text.toggleFavorite : stars > 0 ? text.starCount(stars) : nil,
        ].compactMap { $0 }.joined(separator: ", ")
    }
}

extension AppText {
    private static let calendar = Calendar(identifier: .gregorian)

    /// A day in words. What is not a day of the calendar stays as it is written.
    func day(_ raw: String) -> String {
        let parts = raw.prefix(10).split { ":-/".contains($0) }.compactMap { Int($0) }
        guard parts.count == 3 else { return raw }
        let day = DateComponents(
            calendar: Self.calendar, timeZone: .gmt, year: parts[0], month: parts[1], day: parts[2]
        )
        guard day.isValidDate, let date = day.date else { return raw }
        var style = Date.FormatStyle(date: .long, time: .omitted, locale: locale, calendar: Self.calendar)
        style.timeZone = .gmt
        return date.formatted(style)
    }
}
