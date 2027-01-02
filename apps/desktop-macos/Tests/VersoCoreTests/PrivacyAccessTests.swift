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
        let permissions = Permission.allCases
        #expect(Set(permissions.map(text.permissionName)).count == permissions.count)
        #expect(Set(permissions.map(text.permissionPurpose)).count == permissions.count)
        #expect(Set(permissions.flatMap(\.parts)) == Set(all), "Every access is in the settings")
        #expect(Set(all.map(text.accessMissing)).count == all.count)
        #expect(Set(all.compactMap(\.settingsPage)).count == all.count)
    }

    @Test("Clicking again while macOS asks does not ask twice")
    func asksOnce() async throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("VersoAccess-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: folder) }
        let daemon = DaemonController(directory: folder)
        defer { daemon.shutdown() }
        let model = SettingsModel(daemon: daemon)
        var count = 0
        await model.ask(for: .photos) { access in
            count += 1
            #expect(model.waitingAccess == [.photos])
            await model.ask(for: access) { _ in count += 1 }
        }
        #expect(count == 1)
        #expect(model.waitingAccess.isEmpty)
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
