import AppKit
import Foundation
import Testing
@testable import VersoApp

@Suite("Icons")
struct SymbolTests {
    /// The list that macOS keeps of its symbols, with the version where each one appeared.
    private struct AppleSymbols: Decodable {
        let symbols: [String: String]
        let releases: [String: [String: String]]

        enum CodingKeys: String, CodingKey {
            case symbols
            case releases = "year_to_release"
        }

        static func read() throws -> AppleSymbols {
            let file = "/System/Library/CoreServices/CoreGlyphs.bundle/Contents/Resources/name_availability.plist"
            return try PropertyListDecoder().decode(Self.self, from: Data(contentsOf: URL(fileURLWithPath: file)))
        }
    }

    /// The oldest macOS that Verso supports, as the app itself declares it.
    private static func oldestSystem() throws -> String {
        let plist = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Resources/Info.plist")
        let content = try PropertyListSerialization.propertyList(from: Data(contentsOf: plist), format: nil)
        return try #require((content as? [String: Any])?["LSMinimumSystemVersion"] as? String)
    }

    @Test("Every icon is a symbol of Apple, also on the oldest macOS that Verso supports")
    @MainActor
    func comesFromApple() throws {
        let apple = try AppleSymbols.read(), oldest = try Self.oldestSystem()
        for symbol in Symbol.allCases {
            let year = try #require(apple.symbols[symbol.rawValue], "\(symbol.rawValue) is not a symbol of Apple")
            let version = try #require(apple.releases[year]?["macOS"])
            #expect(
                version.compare(oldest, options: .numeric) != .orderedDescending,
                "\(symbol.rawValue) needs macOS \(version)"
            )
            #expect(symbol.image() != nil)
        }
    }
}
