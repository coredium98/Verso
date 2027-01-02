import Foundation
import Testing
@testable import VersoApp

@Suite("The language of Verso")
struct MacLanguageTests {
    @Test("It is the first one of the Mac that Verso knows")
    func followsTheMac() {
        #expect(MacLanguage.language(of: ["fr-CA", "en-CA"]) == "fr")
        #expect(MacLanguage.language(of: ["es-ES", "fr-FR", "en-US"]) == "fr")
        #expect(MacLanguage.language(of: ["en-GB", "fr-FR"]) == "en")
        #expect(MacLanguage.language(of: ["ja-JP"]) == "en")
    }

    @Test("What an earlier version wrote is forgotten, except another language than the Mac")
    func forgetsWhatNobodyChose() throws {
        for (own, mac, kept) in [("fr", ["fr-CA"], nil), ("fr", ["en-CA"], "fr"), ("en", ["fr-CA"], "en")] {
            let app = "io.github.coredium98.Verso.test.\(UUID().uuidString)"
            let defaults = try #require(UserDefaults(suiteName: app))
            defer { defaults.removePersistentDomain(forName: app) }
            defaults.set([own], forKey: "AppleLanguages")
            MacLanguage.forgetOldChoice(in: defaults, app: app, mac: mac)
            let left = { defaults.persistentDomain(forName: app)?["AppleLanguages"] as? [String] }
            #expect(left()?.first == kept)

            // What the person chooses later in System Settings stays, even the language of the Mac.
            defaults.set(mac, forKey: "AppleLanguages")
            MacLanguage.forgetOldChoice(in: defaults, app: app, mac: mac)
            #expect(left() == mac)
        }
    }
}
