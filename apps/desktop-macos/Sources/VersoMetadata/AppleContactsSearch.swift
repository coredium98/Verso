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
        var birthYear: Int?
    }

    /// What the core needs to find when someone was born.
    public struct Card: Encodable, Sendable, Equatable {
        public let name: String
        public let nickname: String
        /// Contacts can keep a birthday without its year, or no birthday.
        public let birthYear: Int?
    }

    /// Someone of the family of the person who uses the Mac.
    public struct Relation: Encodable, Sendable, Equatable {
        /// "Mother" and "mère": the word of Contacts, and the one it shows.
        public let words: [String]
        public let name: String
    }

    /// The contacts, with the year in which they were born. Never asks for the access.
    public static func birthCards() async -> (cards: [Card], relations: [Relation]) {
        guard PrivacyAccess.contacts.status == .allowed else { return ([], []) }
        return await Task.detached(priority: .userInitiated) {
            (cards(of: contactNames()), familyOfTheOwner())
        }.value
    }

    static func cards(of contacts: [ContactNames]) -> [Card] {
        contacts.map { contact in
            Card(name: fullName(contact), nickname: trimmed(contact.nickname), birthYear: contact.birthYear)
        }.filter { !$0.name.isEmpty || !$0.nickname.isEmpty }
    }

    /// Contacts writes its own words as `_$!<Mother>!$_`, and those of the person as they are.
    static func relation(label: String?, name: String) -> Relation {
        let label = label ?? ""
        let word = label.replacing("_$!<", with: "").replacing(">!$_", with: "")
        let shown = CNLabeledValue<NSString>.localizedString(forLabel: label)
        return Relation(words: [word, shown], name: trimmed(name))
    }

    /// Only the card of the owner tells who "Mom" is.
    private static func familyOfTheOwner() -> [Relation] {
        let keys = [CNContactRelationsKey as CNKeyDescriptor]
        let owner = try? CNContactStore().unifiedMeContactWithKeys(toFetch: keys)
        return (owner?.contactRelations ?? []).map { relation(label: $0.label, name: $0.value.name) }
    }

    private static func fullName(_ contact: ContactNames) -> String {
        [contact.given, contact.family].map(trimmed).filter { !$0.isEmpty }.joined(separator: " ")
    }

    /// The names to offer, without repeats.
    static func names(of contacts: some Sequence<ContactNames>, matching query: String) -> [String] {
        let query = folded(query)
        var seen = Set<String>()
        var names: [String] = []
        for contact in contacts where names.count < maxNames {
            let full = fullName(contact)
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
            CNContactOrganizationNameKey, CNContactRelationsKey, CNContactBirthdayKey,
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
                    },
                    birthYear: contact.birthday?.year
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
