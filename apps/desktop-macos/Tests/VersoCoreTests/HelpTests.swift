import AppKit
import Testing
@testable import VersoApp

@Suite("Help of the app", .serialized)
@MainActor
struct HelpTests {
    @Test("Every page is complete in both languages", arguments: ["en", "fr"])
    func writesPages(language: String) {
        let topics = HelpTopic.all(AppText(language: language))
        #expect(Set(topics.map(\.title)).count == HelpTopic.ID.allCases.count)
        #expect(topics.allSatisfy { !$0.intro.isEmpty && $0.steps.count > 1 })
        let other = HelpTopic.all(AppText(language: language == "en" ? "fr" : "en"))
        #expect(zip(topics, other).allSatisfy { $0.title != $1.title && $0.steps.count == $1.steps.count })
    }

    @Test("The search reads the pages, and the Help menu opens the one that it found")
    func searchesPages() async throws {
        try await withArchive(["a.jpg"]) { archive in
            let help = HelpWindowController(daemon: archive.daemon)
            var found: [String] = []
            help.searchForItems(withSearch: "larger paper", resultLimit: 5) { found = $0.compactMap { $0 as? String } }
            #expect(found == ["print"])
            #expect(help.localizedTitles(forItem: "print") == ["Print Photos"])
            #expect(HelpTopic.matching("zzz", AppText(language: "en")).isEmpty)
            #expect(HelpTopic.matching("etoiles", AppText(language: "fr")).map(\.id).contains(.browse))

            help.makeWindow()
            defer { help.window?.close() }
            #expect(help.window?.title == "Verso Help")
            await archive.daemon.folders.change("setLanguage", ["language": "fr"])
            #expect(help.window?.title == "Aide Verso")
            #expect(help.model.topics.first?.title == "Ajouter vos photos")
        }
    }
}
