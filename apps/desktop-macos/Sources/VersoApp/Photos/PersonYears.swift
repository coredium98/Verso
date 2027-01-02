import Observation
import SwiftUI
import VersoMetadata
import VersoSystem

/// When someone was born and died, and who it is in the contacts, to correct a mistake.
@MainActor
@Observable
final class PersonYears: Identifiable {
    private struct Known: Decodable, Sendable {
        let life: PersonLife
        let contact: String?

        private enum CodingKeys: CodingKey { case contact }

        init(from decoder: Decoder) throws {
            life = try PersonLife(from: decoder)
            contact = try decoder.container(keyedBy: CodingKeys.self).decodeIfPresent(String.self, forKey: .contact)
        }
    }

    let name: String
    private(set) var life: PersonLife?
    /// The contact that the person chose.
    private(set) var contact: String?
    private(set) var isWorking = false

    @ObservationIgnored private let daemon: DaemonController
    @ObservationIgnored private let fail: (any Error) -> Void

    init(name: String, daemon: DaemonController, fail: @escaping (any Error) -> Void) {
        self.name = name
        self.daemon = daemon
        self.fail = fail
    }

    func makeSearch() -> NameSearch { NameSearch(exports: daemon.exports) { [] } }

    func read() async {
        do {
            let known: Known = try await daemon.folders.ask("getKnownPerson", ["name": name])
            (life, contact) = (known.life, known.contact)
        } catch {
            fail(error)
        }
    }

    func save(_ command: String, _ year: Int?) async {
        struct LifeYear: Encodable, Sendable {
            let name: String
            let year: Int?
        }
        await work { [self] in try await daemon.change(command, LifeYear(name: name, year: year)) }
    }

    /// The year then comes from this contact, unless the person wrote another one.
    func link(to contact: String) async {
        await work { [self] in
            try await daemon.change("linkContact", ["name": name, "contact": contact])
            if PrivacyAccess.contacts.status == .allowed { return await daemon.contactYears.update() }
            try await daemon.change("useContacts", [String: String]())
        }
    }

    private func work(_ change: () async throws -> Void) async {
        isWorking = true
        defer { isWorking = false }
        do { try await change() } catch { fail(error) }
        await read()
    }
}

struct PersonYearsView: View {
    let years: PersonYears
    let text: AppText
    @State private var isChoosing = false

    var body: some View {
        if isChoosing {
            ContactChoice(name: years.name, names: years.makeSearch(), text: text) { contact in
                isChoosing = false
                Task { await years.link(to: contact) }
            }
        } else {
            VStack(alignment: .leading, spacing: 12) {
                LifeYearsRow(
                    person: years.life ?? PersonLife(name: years.name, birthYear: nil, deathYear: nil), text: text
                ) { command, _, year in Task { await years.save(command, year) } }
                    .disabled(years.life == nil)
                Divider()
                if let contact = years.contact { Text(text.inContacts(as: contact)) }
                Button(years.contact == nil ? text.chooseContact : text.chooseOtherContact) { isChoosing = true }
                    .disabled(years.isWorking)
            }
            .frame(width: 280)
            .padding(16)
            .task { await years.read() }
        }
    }
}
