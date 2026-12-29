import Foundation
import Testing
@testable import VersoApp

@MainActor
struct ContactSettingsTests {
    @Test("Reads the names of a file, then forgets them")
    func importsAndForgets() async throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("verso-contacts-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: base) }
        let daemon = DaemonController(directory: base.appendingPathComponent("Support"))
        defer { daemon.shutdown() }
        let model = SettingsModel(daemon: daemon)
        await model.readContacts()
        #expect(model.contacts == ContactList(count: 0, addedCount: nil))

        let file = base.appendingPathComponent("contacts.csv")
        try Data("First Name,Last Name\nZoé,Quelquepart\n".utf8).write(to: file)
        _ = try await daemon.exports.importContacts(file.path)
        await model.readContacts()
        #expect(model.contacts?.count == 1)
        let found: [String] = try await daemon.exports.importedContacts(matching: "quelque")
        #expect(found == ["Zoé Quelquepart"])

        await model.clearContacts()
        #expect(model.contacts?.count == 0)
        await #expect(throws: (any Error).self) {
            try await daemon.exports.importContacts(base.appendingPathComponent("missing.vcf").path)
        }
    }
}
