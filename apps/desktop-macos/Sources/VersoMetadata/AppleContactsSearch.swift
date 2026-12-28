import Contacts
import Foundation

extension AppleContactsService {
    private static let minQueryLength = 2
    private static let maxNames = 12

    /// Names of the contacts whose name, nickname, organization or relations contain the text.
    public static func search(_ query: String) async -> [String] {
        let query = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard query.count >= minQueryLength, await PrivacyAccess.contacts.ask() == .allowed else { return [] }
        return await Task.detached(priority: .userInitiated) {
            names(of: contactNames(), matching: query)
        }.value
    }

    struct ContactNames {
        var given = ""
        var family = ""
        var nickname = ""
        var organization = ""
        /// "mère Louise", in the language of the Mac.
        var relations: [String] = []
    }

    /// The names to offer, without repeats.
    static func names(of contacts: some Sequence<ContactNames>, matching query: String) -> [String] {
        let query = folded(query)
        var seen = Set<String>()
        var names: [String] = []
        for contact in contacts where names.count < maxNames {
            let full = [contact.given, contact.family].map(trimmed).filter { !$0.isEmpty }.joined(separator: " ")
            let nickname = trimmed(contact.nickname)
            let organization = trimmed(contact.organization)
            let searched = [full, nickname, organization] + contact.relations
            guard folded(searched.joined(separator: " ")).contains(query) else { continue }

            var offered = [full, nickname].filter { !$0.isEmpty }
            if offered.isEmpty, !organization.isEmpty {
                offered = [organization]
            }
            names += offered.filter { seen.insert($0.lowercased()).inserted }
        }
        return names
    }

    private static func contactNames() -> [ContactNames] {
        let keys = [
            CNContactGivenNameKey, CNContactFamilyNameKey, CNContactNicknameKey,
            CNContactOrganizationNameKey, CNContactRelationsKey,
        ]
        let request = CNContactFetchRequest(keysToFetch: keys.map { $0 as CNKeyDescriptor })
        var contacts: [ContactNames] = []
        try? CNContactStore().enumerateContacts(with: request) { contact, _ in
            contacts.append(
                ContactNames(
                    given: contact.givenName,
                    family: contact.familyName,
                    nickname: contact.nickname,
                    organization: contact.organizationName,
                    relations: contact.contactRelations.map { relation in
                        let label = CNLabeledValue<NSString>.localizedString(forLabel: relation.label ?? "")
                        return "\(label) \(relation.value.name)"
                    }
                )
            )
        }
        return contacts
    }

    private static func trimmed(_ text: String) -> String {
        text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func folded(_ text: String) -> String {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: .current)
    }
}
