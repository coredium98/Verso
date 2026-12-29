import Foundation
import Testing
@testable import VersoApp

@MainActor
struct BackupSettingsTests {
    @Test("Backs up the watched folders, then says when in the language of the person")
    func followsABackup() async throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("verso-backup-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: base) }
        let (photos, disk) = (base.appendingPathComponent("Photos"), base.appendingPathComponent("Disk"))
        for folder in [photos, disk] {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        }
        try Data("photo".utf8).write(to: photos.appendingPathComponent("a.jpg"))
        let daemon = DaemonController(directory: base.appendingPathComponent("Support"))
        defer { daemon.shutdown() }
        await daemon.folders.change("setGlobalPause", ["paused": true])
        _ = try #require(await daemon.folders.add([photos]))

        let model = SettingsModel(daemon: daemon)
        await model.followBackup()
        #expect(model.backup?.folder == nil)
        _ = try await daemon.exports.chooseBackupFolder(disk.path)
        await model.startBackup()

        let backup = try #require(model.backup)
        #expect(backup.progress == nil)
        #expect(backup.safeCount == 1)
        let copy = disk.appendingPathComponent("Verso Backup/Photos/a.jpg")
        #expect(try Data(contentsOf: copy) == Data("photo".utf8))
        #expect(backup.completionDate != nil)

        await model.setBackupOptions(isAutomatic: false, includesCloud: true)
        #expect(model.backup?.isAutomatic == false)
        #expect(model.backup?.includesCloud == true)

        // It was just done: nothing starts, but the settings read how it is.
        var looks = 0
        daemon.automaticBackup.looks.add { looks += 1 }
        await daemon.automaticBackup.look()
        #expect(looks == 1)
        await model.followBackup()
        #expect(model.backup?.completedAt == backup.completedAt)

        let date = Date(timeIntervalSince1970: 1_766_934_000)
        #expect(AppText(language: "fr").backupDone(date, count: 1).contains("28 décembre 2025"))
        #expect(AppText(language: "en").backupDone(date, count: 1).contains("December 28, 2025"))
    }
}
