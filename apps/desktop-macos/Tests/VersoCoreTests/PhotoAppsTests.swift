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
        let icons = PhotoApps.withIcons(forBoth).compactMap(\.icon)
        #expect(icons.filter { $0.hasPrefix("data:image/png;base64,") }.count == forBoth.count)
    }
}
