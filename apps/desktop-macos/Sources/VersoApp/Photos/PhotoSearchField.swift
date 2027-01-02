import AppKit

/// The search of the toolbar. For the photos, it proposes the people, the places and the dates of the folder.
@MainActor
final class PhotoSearchField: NSObject, NSSearchFieldDelegate {
    private unowned let windowController: MainWindowController
    private var browser: PhotoBrowser { windowController.browser }
    private var organize: OrganizeModel { windowController.organize }
    private var findsSubfolders: Bool { windowController.model.screen == .organize }
    private var words: String { findsSubfolders ? organize.search : browser.search.text }
    private weak var item: NSSearchToolbarItem?

    init(windowController: MainWindowController) {
        self.windowController = windowController
    }

    func makeItem(_ identifier: NSToolbarItem.Identifier, text: AppText) -> NSToolbarItem {
        let item = NSSearchToolbarItem(itemIdentifier: identifier)
        item.label = text.search
        item.preferredWidthForSearchField = 220
        item.visibilityPriority = .high
        let field = item.searchField
        field.placeholderString = text.search
        field.setAccessibilityLabel(text.search)
        field.delegate = self
        field.stringValue = words
        if #available(macOS 15, *) { field.suggestionsDelegate = self }
        self.item = item
        return item
    }

    func begin() { item?.beginSearchInteraction() }

    /// Another folder starts without words. A smart album brings its own, and each screen has its own.
    func update() {
        guard let field = item?.searchField, field.stringValue != words else { return }
        field.stringValue = words
    }

    func controlTextDidChange(_ notification: Notification) {
        guard let field = notification.object as? NSSearchField else { return }
        if findsSubfolders { return organize.search = field.stringValue }
        browser.look(for: field.stringValue)
        // The overview describes the photos: what is searched is among them.
        if windowController.model.screen == .overview, browser.search.isActive { windowController.selectTab(.studio) }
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
        let hasNone = findsSubfolders || text.trimmingCharacters(in: .whitespaces).isEmpty
        // The answer can come after the window is gone.
        Task { [browser] in
            let found = hasNone ? [] : await browser.suggestions(for: text)
            guard textField.stringValue == text else { return }
            respond(NSSuggestionItemResponse(items: found.map { suggestion in
                var item = NSSuggestionItem(representedValue: suggestion, title: suggestion.label)
                item.secondaryTitle = suggestion.count.formatted()
                item.image = suggestion.kind.symbol.image()
                return item
            }))
        }
    }

    /// The text only changes once the suggestion is chosen.
    func textField(
        _ textField: NSTextField, textCompletionFor item: NSSuggestionItem<SearchSuggestion>
    ) -> String? { nil }

    func textField(_ textField: NSTextField, didSelect item: NSSuggestionItem<SearchSuggestion>) {
        if windowController.model.screen == .overview { windowController.selectTab(.studio) }
        browser.add(item.representedValue.token)
        textField.stringValue = ""
    }
}
