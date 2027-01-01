import Foundation
import Testing
@testable import VersoApp

@Suite("Details of a photo in words")
struct PhotoDescriptionTests {
    @Test("Shows only what is known of a date", arguments: [
        ("1985:01:01 12:00:00", "1985", "1985"),
        ("1985:07:01 12:00:00", "juillet 1985", "July 1985"),
        ("1985:07:14 12:00:00", "14 juillet 1985", "July 14, 1985"),
        ("1985", "1985", "1985"),
        ("1985-07", "juillet 1985", "July 1985"),
        // A camera wrote this hour, and a person chose this day.
        ("1985:01:01 09:30:00", "1 janvier 1985", "January 1, 1985"),
        ("1985-01-01", "1 janvier 1985", "January 1, 1985"),
        ("1985:02:31 12:00:00", "1985:02:31 12:00:00", "1985:02:31 12:00:00"),
        ("été 1985", "été 1985", "été 1985"),
        ("19850714", "19850714", "19850714"),
    ])
    func writesDates(raw: String, french: String, english: String) {
        #expect(AppText(language: "fr").day(raw) == french)
        #expect(AppText(language: "en").day(raw) == english)
    }
}
