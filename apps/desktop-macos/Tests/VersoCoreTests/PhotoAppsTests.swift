import Foundation
import Testing
@testable import VersoApp

@Suite("Other apps")
@MainActor
struct PhotoAppsTests {
    @Test("Names the apps that open all the photos, each one once")
    func namesApps() throws {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoApps-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let paths = try ["a.jpg", "b.tif"].map { name in
            let photo = folder.appendingPathComponent(name)
            try TestPicture.write(TestPicture.grid(cell: 16), to: photo)
            return photo.path
        }
        let forBoth = PhotoApps.apps(for: paths)
        // Every Mac has Preview.
        #expect(forBoth.contains { $0.id.hasSuffix("/Preview.app") })
        #expect(Set(forBoth.map(\.name)).count == forBoth.count)
        #expect(forBoth.allSatisfy { !$0.name.hasSuffix(".app") })
        let forFirst = Set(PhotoApps.apps(for: [paths[0]]).map(\.name))
        #expect(forFirst.isSuperset(of: forBoth.map(\.name)))
        #expect(PhotoApps.apps(for: []).isEmpty)

        // At most one app is the default, and it comes first.
        #expect(forBoth.dropFirst().filter(\.isDefault).isEmpty)
        #expect(forBoth.allSatisfy { PhotoApps.icon(of: $0.id).isValid })
    }

    /// A real app folder, as an installer leaves it.
    private func install(_ name: String, in folder: URL) throws -> URL {
        let app = folder.appendingPathComponent("\(name).app")
        let contents = app.appendingPathComponent("Contents")
        try FileManager.default.createDirectory(at: contents, withIntermediateDirectories: true)
        let about = [
            "CFBundleName": name, "CFBundleIdentifier": "test.\(name)", "CFBundlePackageType": "APPL",
            "LSApplicationCategoryType": "public.app-category.photography",
        ]
        try PropertyListEncoder().encode(about).write(to: contents.appendingPathComponent("Info.plist"))
        return app
    }

    @Test("An app that arrives is told once, edits the photos, and can leave the menus")
    func followsApps() async throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("VersoApps-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: base) }
        let daemon = DaemonController(directory: base.appendingPathComponent("State"))
        defer { daemon.shutdown() }
        let list = daemon.photoApps
        #expect(await list.read(looksForNew: true) == nil, "What was there before Verso is not news")
        #expect(list.apps.contains { $0.name == "Preview" || $0.name == "Aperçu" })
        #expect(!list.apps.contains { $0.id.contains("/.") }, "Developer tools hide their apps")

        let app = try install("Retouche", in: base)
        await daemon.folders.change("addPhotoApp", ["appID": app.path])
        #expect(await list.read(looksForNew: true)?.name == "Retouche")
        #expect(await list.read(looksForNew: true) == nil)

        await list.edit(with: app.path)
        #expect(list.editor?.id == app.path)
        await list.show(app.path, false)
        #expect(list.apps.first { $0.id == app.path }?.isShown == false)
        #expect(list.editor?.id != app.path)

        // It is shown again when the person looks for it, and leaves with its file.
        await list.add(app.path)
        #expect(list.editor?.id == app.path)
        try FileManager.default.removeItem(at: app)
        await list.read()
        #expect(!list.apps.contains { $0.id == app.path })
        await list.edit(with: nil)
        #expect(list.editor == nil)
    }
}
