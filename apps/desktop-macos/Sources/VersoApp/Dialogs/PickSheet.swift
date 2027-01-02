import SwiftUI

/// A list to choose from, where a new name makes a new item.
struct PickQuestion {
    struct Choice: Identifiable {
        let id: String
        let name: String
    }

    enum Answer: Equatable {
        case existing(String)
        case new(String)
    }

    let title: String
    let prompt: String
    let choices: [Choice]
    let symbol: Symbol
    let confirm: String
    let createConfirm: String
    /// What the line of a new item says.
    let create: (String) -> String
    /// A folder is made at the top: its name is not a path.
    var refuses: Set<Character> = []
}

/// Chooses an album or a folder, or names a new one.
struct PickSheet: View {
    /// The line that makes a new item. No identifier is empty.
    private static let newItem = ""

    let question: PickQuestion
    let text: AppText
    let answer: (PickQuestion.Answer) -> Void
    let close: () -> Void
    @State private var words = ""
    @State private var selection: String?
    @FocusState private var isTyping: Bool

    private var typed: String { words.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var found: [PickQuestion.Choice] {
        typed.isEmpty ? question.choices : question.choices.filter { $0.name.localizedStandardContains(typed) }
    }

    private var canCreate: Bool {
        !typed.isEmpty && !typed.contains(where: question.refuses.contains)
            && !question.choices.contains { $0.name.localizedCaseInsensitiveCompare(typed) == .orderedSame }
    }

    private var lines: [String] { found.map(\.id) + (canCreate ? [Self.newItem] : []) }

    /// The line that Return uses.
    private var chosen: String? { selection.flatMap { lines.contains($0) ? $0 : nil } ?? lines.first }

    var body: some View {
        SheetFrame(
            width: 420, confirm: chosen == Self.newItem ? question.createConfirm : question.confirm,
            canConfirm: chosen != nil, text: text, action: confirm, close: close
        ) {
            VStack(alignment: .leading, spacing: 12) {
                SheetTitle(title: question.title).textStyle(.headline)
                TextField(question.prompt, text: $words)
                    .textFieldStyle(.roundedBorder)
                    .labelsHidden()
                    .focused($isTyping)
                    .onKeyPress(.downArrow) { move(1) }
                    .onKeyPress(.upArrow) { move(-1) }
                ScrollViewReader { scroll in
                    List(selection: Binding { chosen } set: { selection = $0 }) {
                        ForEach(found) { Label($0.name, symbol: question.symbol).tag($0.id) }
                        if canCreate { Label(question.create(typed), symbol: .plus).tag(Self.newItem) }
                    }
                    .contextMenu(forSelectionType: String.self) { _ in } primaryAction: { _ in confirm() }
                    .onChange(of: chosen) { _, line in
                        if let line { scroll.scrollTo(line) }
                    }
                }
                .listStyle(.bordered)
                .frame(height: 220)
            }
            .padding([.horizontal, .top], 20)
            .padding(.bottom, 12)
        }
        .onAppear { isTyping = true }
        .onChange(of: words) { selection = nil }
    }

    private func move(_ offset: Int) -> KeyPress.Result {
        let lines = lines
        guard let position = lines.firstIndex(where: { $0 == chosen }) else { return .ignored }
        selection = lines[min(max(position + offset, 0), lines.count - 1)]
        return .handled
    }

    private func confirm() {
        guard let chosen else { return }
        close()
        answer(chosen == Self.newItem ? .new(typed) : .existing(chosen))
    }
}
