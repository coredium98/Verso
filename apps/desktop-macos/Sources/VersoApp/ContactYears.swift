import AppKit
import Contacts
import VersoMetadata
import VersoSystem

/// A birth year that Verso took from a contact.
struct ContactYear: Decodable, Equatable, Identifiable, Sendable {
    /// As it is written on the photos.
    let name: String
    let year: Int
    let contact: String
    var id: String { name }
}

/// Keeps the birth years of the people of the photos like those of the contacts: as soon as Verso can
/// read them, at each start, and when they change. The core decides what leaves no doubt.
@MainActor
final class ContactYears {
    /// How many years were just taken. Nobody asked for them, so the window says it.
    let news = Observers<Int>()

    private let core: SharedCore
    private let folders: WatchedFolders
    private var observations: [(NotificationCenter, any NSObjectProtocol)] = []
    private var waiting: Task<Void, Never>?
    private var wasAllowed = false

    /// Contacts often tells several changes at once.
    private static let pause = Duration.seconds(1)

    init(core: SharedCore, folders: WatchedFolders) {
        self.core = core
        self.folders = folders
    }

    func start() {
        let center = NotificationCenter.default
        func follow(_ name: Notification.Name, _ act: @escaping @MainActor (ContactYears) -> Void) {
            let observation = center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { if let self { act(self) } }
            }
            observations.append((center, observation))
        }
        follow(.CNContactStoreDidChange) { $0.updateSoon() }
        // The person can come back from System Settings with another answer.
        follow(NSApplication.didBecomeActiveNotification) { years in Task { await years.updateIfOpened() } }
        Task { await updateIfOpened() }
    }

    func stop() {
        waiting?.cancel()
        observations.forEach { $0.0.removeObserver($0.1) }
        observations = []
    }

    /// Reads the contacts the first time that Verso can.
    func updateIfOpened() async {
        let isAllowed = PrivacyAccess.contacts.status == .allowed
        defer { wasAllowed = isAllowed }
        if isAllowed, !wasAllowed { await update() }
    }

    private func updateSoon() {
        waiting?.cancel()
        waiting = Task {
            try? await Task.sleep(for: Self.pause)
            if !Task.isCancelled { await update() }
        }
    }

    /// Nothing when Verso cannot read the contacts.
    func update() async {
        guard PrivacyAccess.contacts.status == .allowed else { return }
        wasAllowed = true
        let (contacts, relations) = await AppleContactsService.birthCards()
        try? await use(contacts, relations)
    }

    func use(_ contacts: [AppleContactsService.Card], _ relations: [AppleContactsService.Relation]) async throws {
        struct Request: Encodable, Sendable {
            let contacts: [AppleContactsService.Card]
            let relations: [AppleContactsService.Relation]
        }
        let request = Request(contacts: contacts, relations: relations)
        let list: ContactList = try await core.inBackground { try $0.call("useContacts", request) }
        tell(list)
    }

    /// What is on screen asks again, also when it only learns that a contact does not say the year.
    func tell(_ list: ContactList) {
        folders.pushSnapshot()
        if list.newYearCount > 0 { news.send(list.newYearCount) }
    }
}
