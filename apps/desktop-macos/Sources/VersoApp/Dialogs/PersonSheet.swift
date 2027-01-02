import SwiftUI

/// Gives the right name to someone that was taken for someone else.
struct PersonSheet: View {
    let wrongName: String
    let photoCount: Int
    let names: NameSearch
    let text: AppText
    /// An empty name takes the wrong one away.
    let answer: (String) -> Void
    let close: () -> Void
    @State private var name = ""
    @State private var contact: NewContact?
    @FocusState private var isTyping: Bool

    private var typed: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        SheetFrame(
            width: 440, confirm: typed.isEmpty ? text.removeName : text.changeName, canConfirm: typed != wrongName,
            text: text,
            action: {
                close()
                answer(typed)
            },
            close: close
        ) {
            Form {
                Section {
                    TextField(text.personName, text: Binding { name } set: { typed in
                        guard typed != name else { return }
                        name = typed
                        names.look(for: typed)
                    }, prompt: Text(text.rightNamePrompt))
                        .focused($isTyping)
                    NameChoices(names: names, text: text, choose: { chosen in
                        name = chosen
                        names.look(for: "")
                    }, create: { contact = NewContact(name: $0) })
                } header: {
                    SheetTitle(title: text.whoIsReally(photoCount), note: text.wrongPersonNote(wrongName, photoCount))
                }
            }
            .formStyle(.grouped)
        }
        .onAppear { isTyping = true }
        .sheet(item: $contact) { contact in
            NewContactSheet(contact: contact, text: text) { created, _ in
                name = created
                names.look(for: "")
            }
        }
    }
}
