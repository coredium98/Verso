import AppKit
import Testing
@testable import VersoApp

@Suite("Welcome and news", .serialized)
@MainActor
struct IntroductionTests {
    @Test("The pages name the tabs and the icons as the app does", arguments: ["en", "fr"])
    func writesPages(language: String) async throws {
        try await withArchive(["a.jpg"]) { archive in
            await archive.daemon.folders.change("setLanguage", ["language": language])
            let text = AppText(language: language)
            let welcome: Introduction? = try await archive.daemon.folders.ask("getIntroduction", ["page": "welcome"])
            let news: Introduction? = try await archive.daemon.folders.ask("getIntroduction", ["page": "news"])
            let pages = try #require(welcome).pages
            #expect(pages[0].title == text.welcomeToVerso)
            #expect(pages[1].items.map(\.title) == [text.overview, text.photos, text.organization])
            #expect(news?.pages.map(\.title) == [text.whatsNew])
            let items = (pages + (news?.pages ?? [])).flatMap(\.items)
            #expect(items.filter { Symbol(rawValue: $0.symbol) == nil }.isEmpty)
        }
    }

    @Test("The news open once after an update, and again from the menu")
    func showsNewsOnce() async throws {
        try await withArchive(["a.jpg"]) { archive in
            let controller = archive.controller
            controller.introduce()
            try await until { controller.hasSheet }
            try key("\r", 36, in: controller)
            try await until { !controller.hasSheet }

            func unseen() async throws -> Introduction? {
                try await archive.daemon.folders.ask("getIntroduction", [String: String]())
            }
            for _ in 0..<40 where try await unseen() != nil { try await Task.sleep(for: .milliseconds(50)) }
            #expect(try await unseen() == nil)
            controller.introduce()
            try await Task.sleep(for: .milliseconds(300))
            #expect(!controller.hasSheet)
            controller.introduce(.news)
            try await until { controller.hasSheet }
            try key("\u{1b}", 53, in: controller)
            try await until { !controller.hasSheet }
        }
    }

    /// Return says yes to the sheet, and Escape leaves it.
    private func key(_ text: String, _ code: UInt16, in controller: MainWindowController) throws {
        let sheet = try #require(controller.window?.attachedSheet)
        let event = try #require(NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: [], timestamp: 0, windowNumber: sheet.windowNumber,
            context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: false, keyCode: code
        ))
        sheet.sendEvent(event)
    }
}
