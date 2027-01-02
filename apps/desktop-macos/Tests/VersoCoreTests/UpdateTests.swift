import CryptoKit
import Foundation
import Testing
@testable import VersoApp

/// Real apps, signed on this Mac, that replace each other. The new one comes from the disk, never from the network.
@Suite("Updates")
@MainActor
struct UpdateTests {
    private struct Apps {
        let folder: URL
        let installed: URL
        let archive: URL

        func file(sha256: String? = nil) throws -> UpdateCheck.File {
            let data = try Data(contentsOf: archive)
            let sum = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
            return .init(url: archive, size: data.count, sha256: sha256 ?? sum)
        }

        var installedVersion: String? {
            NSDictionary(contentsOf: installed.appending(path: "Contents/Info.plist"))?["CFBundleShortVersionString"] as? String
        }
    }

    private func run(_ tool: String, _ arguments: String...) throws {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: tool)
        process.arguments = arguments
        process.standardError = FileHandle.nullDevice
        try process.run()
        process.waitUntilExit()
        try #require(process.terminationStatus == 0, "\(tool) \(arguments)")
    }

    private func makeApp(at app: URL, version: String, identifier: String, oldestMac: String) throws {
        let code = app.appending(path: "Contents/MacOS")
        try FileManager.default.createDirectory(at: code, withIntermediateDirectories: true)
        try FileManager.default.copyItem(at: URL(fileURLWithPath: "/usr/bin/true"), to: code.appending(path: "Verso"))
        let info = [
            "CFBundleIdentifier": identifier, "CFBundleShortVersionString": version, "CFBundleExecutable": "Verso",
            "CFBundlePackageType": "APPL", "LSMinimumSystemVersion": oldestMac,
        ]
        try (info as NSDictionary).write(to: app.appending(path: "Contents/Info.plist"))
        try run("/usr/bin/codesign", "--force", "--sign", "-", app.path)
    }

    private func withApps(
        version: String = "2.0.0", identifier: String = "test.verso", oldestMac: String = "14.0",
        change: (URL) throws -> Void = { _ in }, _ body: (Apps) async throws -> Void
    ) async throws {
        let folder = FileManager.default.temporaryDirectory.appending(path: "VersoUpdate-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: folder) }
        let installed = folder.appending(path: "Installed/Verso.app"), new = folder.appending(path: "New/Verso.app")
        try makeApp(at: installed, version: "1.0.0", identifier: "test.verso", oldestMac: "14.0")
        try makeApp(at: new, version: version, identifier: identifier, oldestMac: oldestMac)
        try change(new)
        let archive = folder.appending(path: "Verso-macOS-arm64.zip")
        try run("/usr/bin/ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", new.path, archive.path)
        try await body(Apps(folder: folder, installed: installed, archive: archive))
    }

    private func fetch(_ apps: Apps, _ file: UpdateCheck.File) async throws -> (AppUpdate, URL) {
        let update = AppUpdate(file: file, version: "2.0.0", app: apps.installed)
        let folder = apps.folder.appending(path: "Work-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return (update, try await update.fetch(in: folder) { _ in })
    }

    @Test("The new app takes the place of the one that is installed")
    func replaces() async throws {
        try await withApps { apps in
            #expect(AppUpdate.canReplace(apps.installed))
            let (update, new) = try await fetch(apps, try apps.file())
            #expect(apps.installedVersion == "1.0.0", "Nothing changes before the checks")
            try update.install(new)
            #expect(apps.installedVersion == "2.0.0")
            try run("/usr/bin/codesign", "--verify", "--strict", apps.installed.path)
        }
    }

    @Test("A file that is not the announced one changes nothing")
    func refusesAnotherFile() async throws {
        try await withApps { apps in
            let file = try apps.file(sha256: String(repeating: "0", count: 64))
            await #expect(throws: AppUpdate.Failure.damaged) { try await fetch(apps, file) }
            #expect(apps.installedVersion == "1.0.0")
        }
        try await withApps(version: "1.9.0") { apps in
            await #expect(throws: AppUpdate.Failure.damaged) { try await fetch(apps, try apps.file()) }
        }
        try await withApps(identifier: "test.other") { apps in
            await #expect(throws: AppUpdate.Failure.damaged) { try await fetch(apps, try apps.file()) }
        }
    }

    @Test("An app that changed since it was signed is refused, and one for a newer macOS")
    func refusesChangedApp() async throws {
        try await withApps(change: { app in
            try Data("changed".utf8).write(to: app.appending(path: "Contents/added.txt"))
        }) { apps in
            await #expect(throws: AppUpdate.Failure.damaged) { try await fetch(apps, try apps.file()) }
        }
        try await withApps(oldestMac: "99.0") { apps in
            await #expect(throws: AppUpdate.Failure.needsNewerMac("99.0")) { try await fetch(apps, try apps.file()) }
        }
    }

    @Test("macOS runs some apps from a place where they cannot change")
    func knowsWhereItCannotReplace() throws {
        #expect(!AppUpdate.canReplace(URL(fileURLWithPath: "/private/var/folders/AppTranslocation/1/d/Verso.app")))
        #expect(!AppUpdate.canReplace(URL(fileURLWithPath: "/System/Applications/Calculator.app")))
    }

    @Test("Coming back to Verso asks GitHub again, but not each time")
    func asksNowAndThen() {
        let now = Date.now
        #expect(UpdateCheck.isDue(after: nil, now: now))
        #expect(!UpdateCheck.isDue(after: now.addingTimeInterval(-60), now: now))
        #expect(UpdateCheck.isDue(after: now.addingTimeInterval(-3600), now: now))
    }
}
