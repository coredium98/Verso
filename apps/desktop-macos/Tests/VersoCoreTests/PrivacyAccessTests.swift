import AppKit
import Testing
@testable import VersoApp
@testable import VersoMetadata

/// No test asks macOS for an access: that would show a question to the person who runs them.
@Suite("Privacy access")
@MainActor
struct PrivacyAccessTests {
    @Test("Every access has its own texts and its own page in System Settings", arguments: ["en", "fr"])
    func explainsEveryAccess(language: String) {
        let text = AppText(language: language)
        let all = PrivacyAccess.allCases
        #expect(Set(all.map(text.accessName)).count == all.count)
        #expect(Set(all.map(text.accessPurpose)).count == all.count)
        #expect(Set(all.map(text.accessMissing)).count == all.count)
        #expect(Set(all.compactMap(\.settingsPage)).count == all.count)
    }

    @Test("A refusal offers to open System Settings", arguments: PrivacyAccess.allCases)
    func offersSettings(access: PrivacyAccess) {
        let text = AppText(language: "en")
        #expect(text.message(for: PrivacyRefusal(access: access)) == text.accessMissing(access))
        let alert = PrivacyAlert.make(access, text: text)
        #expect(alert.messageText == text.accessMissing(access))
        #expect(alert.buttons.map(\.title) == ["Open System Settings", "Not Now"])
    }
}
