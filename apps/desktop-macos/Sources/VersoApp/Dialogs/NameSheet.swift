import SwiftUI

/// What a sheet wants a name for.
struct NameQuestion {
    let title: String
    let label: String
    var note: String?
    var name = ""
    /// Without a name, the action still makes sense.
    var isOptional = false
    let confirm: String
}

/// Asks for one name.
struct NameSheet: View {
    let question: NameQuestion
    let text: AppText
    let answer: (String) -> Void
    let close: () -> Void
    @State private var name: String
    @FocusState private var isTyping: Bool

    init(question: NameQuestion, text: AppText, answer: @escaping (String) -> Void, close: @escaping () -> Void) {
        self.question = question
        self.text = text
        self.answer = answer
        self.close = close
        _name = State(initialValue: question.name)
    }

    private var typed: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        SheetFrame(
            width: 420, confirm: question.confirm,
            canConfirm: question.isOptional || !(typed.isEmpty || typed == question.name), text: text,
            action: {
                close()
                answer(typed)
            },
            close: close
        ) {
            Form {
                Section {
                    TextField(question.label, text: $name).focused($isTyping)
                } header: {
                    SheetTitle(title: question.title, note: question.note)
                }
            }
            .formStyle(.grouped)
        }
        .onAppear { isTyping = true }
    }
}
