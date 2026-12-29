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

        // A deleted photo comes back, and everything can go to another folder.
        let photo = photos.appendingPathComponent("a.jpg")
        try FileManager.default.removeItem(at: photo)
        let lost = try await model.findLostPhotos()
        #expect(lost.moments == [LostPhotos.Moment(id: "latest", date: nil, isUncertain: false, count: 1, files: ["Photos/a.jpg"])])
        await model.restorePhotos(of: ["latest"])
        #expect(try Data(contentsOf: photo) == Data("photo".utf8))
        #expect(model.backup?.restored != nil)
        _ = try await daemon.exports.restoreEverything(base.path)
        await model.followBackup()
        #expect(model.backup?.restored?.contains("1") == true)

        await model.restoreSettings()
        #expect(model.problem == nil)
        #expect(model.backup?.restored?.contains("albums") == true)

        // It was just done: nothing starts, but the settings read how it is.
        var looks = 0
        daemon.automaticBackup.looks.add { looks += 1 }
        await daemon.automaticBackup.look()
        #expect(looks == 1)
        await model.followBackup()
        #expect(model.backup?.completedAt == backup.completedAt)

        let earlier = LostPhotos.Moment(id: "x", date: "2026-12-28T14:03:22", isUncertain: false, count: 1, files: [])
        let parts = Calendar.current.dateComponents([.day, .hour, .minute], from: try #require(earlier.noticed))
        #expect(parts == DateComponents(day: 28, hour: 14, minute: 3))

        let date = Date(timeIntervalSince1970: 1_766_934_000)
        #expect(AppText(language: "fr").backupDone(date, count: 1).contains("28 décembre 2025"))
        #expect(AppText(language: "en").backupDone(date, count: 1).contains("December 28, 2025"))
    }
}
