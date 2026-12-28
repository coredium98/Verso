import Foundation
import Testing
@testable import VersoCore
@testable import VersoSystem

@Suite("State and history safety")
struct StateSafetyTests {
    @Test("Keeps a damaged state file aside and starts from the last good copy")
    func recoversFromDamagedState() throws {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoState-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let store = RuleStore(fileURL: folder.appendingPathComponent("state.json"))
        let state = PersistedAppState(uiLanguage: "en", rules: [FolderRule(folderPath: "/archive")])
        try store.save(state)
        #expect(store.load().rules.map(\.folderPath) == ["/archive"])

        let damaged = Data("{ \"rules\": [".utf8)
        try damaged.write(to: store.fileURL)
        #expect(store.load().rules.map(\.folderPath) == ["/archive"])

        let kept = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
            .first { $0.lastPathComponent.contains("damaged") }
        #expect(try Data(contentsOf: #require(kept)) == damaged)
    }

    @Test("Never cuts the latest action when the history is trimmed")
    func trimsWholeActions() {
        func record(_ index: Int, batch: UUID?) -> RenameRecord {
            RenameRecord(
                ruleID: UUID(),
                directoryPath: "/archive",
                originalFilename: "\(index)",
                newFilename: "new \(index)",
                appliedPrefix: "",
                sequenceNumber: index,
                batchID: batch
            )
        }
        let latest = UUID()
        var records = (0..<30).map { record($0, batch: latest) } + (30..<60).map { record($0, batch: nil) }
        RenameHistory.trim(&records, limit: 10)
        #expect(records.count == 30)

        RenameHistory.trim(&records, limit: 40)
        #expect(records.count == 30)
    }
}
