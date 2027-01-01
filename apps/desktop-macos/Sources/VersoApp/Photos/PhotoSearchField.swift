import AppKit

/// The search of the toolbar. It proposes the people, the places and the dates of the folder.
@MainActor
final class PhotoSearchField: NSObject, NSSearchFieldDelegate {
    private let browser: PhotoBrowser
    private weak var item: NSSearchToolbarItem?

    init(browser: PhotoBrowser) {
        self.browser = browser
    }

    func makeItem(_ identifier: NSToolbarItem.Identifier, text: AppText) -> NSToolbarItem {
        let item = NSSearchToolbarItem(itemIdentifier: identifier)
        item.label = text.search
        item.preferredWidthForSearchField = 220
        let field = item.searchField
        field.placeholderString = text.search
        field.delegate = self
        field.stringValue = browser.search.text
        if #available(macOS 15, *) { field.suggestionsDelegate = self }
        self.item = item
        return item
    }

    func begin() { item?.beginSearchInteraction() }

    /// Another folder starts without words. A smart album brings its own.
    func update() {
        guard let field = item?.searchField, field.stringValue != browser.search.text else { return }
        field.stringValue = browser.search.text
    }

    func controlTextDidChange(_ notification: Notification) {
        guard let field = notification.object as? NSSearchField else { return }
        browser.look(for: field.stringValue)
    }
}

@available(macOS 15, *)
extension PhotoSearchField: NSTextSuggestionsDelegate {
    typealias SuggestionItemType = SearchSuggestion

    func textField(
        _ textField: NSTextField,
        provideUpdatedSuggestions respond: @escaping (NSSuggestionItemResponse<SearchSuggestion>) -> Void
    ) {
        let text = textField.stringValue
        Task {
            let found = text.trimmingCharacters(in: .whitespaces).isEmpty ? [] : await browser.suggestions(for: text)
            guard textField.stringValue == text else { return }
            respond(NSSuggestionItemResponse(items: found.map { suggestion in
                var item = NSSuggestionItem(representedValue: suggestion, title: suggestion.label)
                item.secondaryTitle = suggestion.count.formatted()
                item.image = NSImage(systemSymbolName: suggestion.kind.symbol, accessibilityDescription: nil)
                return item
            }))
        }
    }

    /// The text only changes once the suggestion is chosen.
    func textField(
        _ textField: NSTextField, textCompletionFor item: NSSuggestionItem<SearchSuggestion>
    ) -> String? { nil }

    func textField(_ textField: NSTextField, didSelect item: NSSuggestionItem<SearchSuggestion>) {
        browser.add(item.representedValue.token)
        textField.stringValue = ""
    }
}
