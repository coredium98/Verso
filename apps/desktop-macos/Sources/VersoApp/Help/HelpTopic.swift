import Foundation

/// A page of the help. The menus are named by the same texts as the menus themselves.
struct HelpTopic: Identifiable, Hashable {
    enum ID: String, CaseIterable {
        case start, details, browse, faces, undo, names, overview, duplicates, family, share, print, backup, privacy
        case shortcuts
    }

    let id: ID
    let symbol: Symbol
    let title: String
    let intro: String
    let steps: [String]

    /// Every word of the search is in the page.
    func matches(_ search: String) -> Bool {
        let page = ([title, intro] + steps).joined(separator: " ")
        return search.split(whereSeparator: \.isWhitespace).allSatisfy { page.localizedStandardContains($0) }
    }

    static func all(_ text: AppText) -> [HelpTopic] { ID.allCases.map { text.helpTopic($0) } }

    static func matching(_ search: String, _ text: AppText) -> [HelpTopic] {
        all(text).filter { $0.matches(search) }
    }
}
