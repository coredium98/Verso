import SwiftUI
import VersoMetadata
import VersoSystem

/// Who to add to Contacts, and the face that can be the picture.
struct NewContact: Identifiable {
    let name: String
    var photo: (path: String, modified: Int64, face: FaceRegion?)?
    var id: String { name }
}

/// Adds a person to the Contacts app.
struct NewContactSheet: View {
    let contact: NewContact
    let text: AppText
    /// The name as Contacts writes it, and false when this person was already there.
    let done: (String, Bool) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var given: String
    @State private var family: String
    @State private var nickname = ""
    @State private var email = ""
    @State private var phone = ""
    @State private var usesPortrait = true
    @State private var isSaving = false
    @State private var problem: String?

    init(contact: NewContact, text: AppText, done: @escaping (String, Bool) -> Void) {
        self.contact = contact
        self.text = text
        self.done = done
        let names = contact.name.split(separator: " ", maxSplits: 1).map { $0.trimmingCharacters(in: .whitespaces) }
        _given = State(initialValue: names.first ?? "")
        _family = State(initialValue: names.count > 1 ? names[1] : "")
    }

    var body: some View {
        VStack(spacing: 0) {
            Form {
                Section {
                    TextField(text.firstName, text: $given)
                    TextField(text.lastName, text: $family)
                    TextField(text.nickname, text: $nickname)
                    TextField(text.email, text: $email)
                    TextField(text.phone, text: $phone)
                } header: {
                    SectionTitle(text.newContact)
                } footer: {
                    Text(text.newContactNote).foregroundStyle(.secondary)
                }
                if let photo = contact.photo {
                    Section {
                        Toggle(isOn: $usesPortrait) {
                            HStack {
                                PhotoPicture(path: photo.path, modified: photo.modified, side: 40, face: photo.face)
                                    .frame(width: 40, height: 40)
                                    .clipShape(.circle)
                                    .accessibilityHidden(true)
                                Text(text.usePortrait)
                            }
                        }
                    }
                }
                if let problem {
                    Label(problem, symbol: .exclamationmarkTriangleFill).foregroundStyle(.red)
                }
            }
            .formStyle(.grouped)
            HStack {
                Spacer()
                Button(text.cancel, role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
                Button(text.create, action: create).keyboardShortcut(.defaultAction).disabled(!canCreate)
            }
            .padding(16)
        }
        .frame(width: 400)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func filled(_ name: String) -> String? {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return name.isEmpty ? nil : name
    }

    private var canCreate: Bool { !isSaving && [given, family, nickname].contains { filled($0) != nil } }

    private func create() {
        let photo = usesPortrait ? contact.photo : nil
        let payload = CreateContactPayloadDTO(
            givenName: filled(given) ?? "", familyName: filled(family), nickname: filled(nickname),
            email: filled(email), phone: filled(phone), photoFilePath: photo?.path,
            faceCrop: photo?.face.map { ContactFaceCropDTO(x: $0.x, y: $0.y, width: $0.width, height: $0.height) }
        )
        isSaving = true
        Task {
            defer { isSaving = false }
            do {
                let result = try await AppleContactsService.createContact(payload)
                done(result.displayName, result.created)
                dismiss()
            } catch {
                problem = text.message(for: error)
            }
        }
    }
}
