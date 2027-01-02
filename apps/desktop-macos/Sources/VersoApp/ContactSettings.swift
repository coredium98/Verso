import SwiftUI

/// The names that the person brought from another service.
struct ContactList: Decodable, Equatable {
    let count: Int
    /// Absent when no file was read.
    var addedCount: Int?
    /// The birth years that Verso took from these contacts, and from those of the Mac.
    var years: [ContactYear] = []
    var newYearCount = 0
}

struct ContactSettings: View {
    let model: SettingsModel

    private var text: AppText { model.text }

    var body: some View {
        Section {
            LabeledContent {
                Button(text.importContacts) { Task { await model.importContacts() } }
            } label: {
                Text(text.otherContacts)
                Text(text.otherContactsNote)
            }
            if let contacts = model.contacts, contacts.count > 0 {
                LabeledContent {
                    Button(text.forgetContacts) { Task { await model.clearContacts() } }
                } label: {
                    Text(text.contactCount(contacts.count))
                    if let added = contacts.addedCount {
                        Text(text.contactsAdded(added))
                    }
                }
            }
            if let years = model.contacts?.years, !years.isEmpty {
                DisclosureGroup(text.yearsOfContacts(years.count)) {
                    ForEach(years) { known in
                        LabeledContent {
                            Text(String(known.year)).monospacedDigit()
                        } label: {
                            Text(known.name)
                            Text(text.yearFromContact(known.contact))
                        }
                    }
                }
            }
        }
    }
}
