import Foundation
import Testing
@testable import VersoMetadata

@Suite("Shared core bridge")
struct SharedCoreTests {
    private func inTemporaryFolder(_ body: (URL) throws -> Void) throws {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoSharedCore-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        try body(folder)
    }

    private func fixture(_ name: String, in folder: URL) throws -> URL {
        let repository = (0..<5).reduce(URL(fileURLWithPath: #filePath)) { url, _ in
            url.deletingLastPathComponent()
        }
        let copy = folder.appendingPathComponent(name)
        try FileManager.default.copyItem(
            at: repository.appendingPathComponent("crates/verso-core/fixtures/\(name)"),
            to: copy
        )
        return copy
    }

    @Test("Edits a HEIC photo, follows a rename, and undoes each action in turn", arguments: ["camera.heic", "camera.jpg"])
    func editsAndUndoesInTurn(name: String) throws {
        try inTemporaryFolder { folder in
            let core = makeSharedCore(in: folder)
            let photo = try fixture(name, in: folder)
            let before = try #require(MediaMetadataInspector.inspect(filePath: photo.path))
            #expect(!core.canUndoMetadata)

            try writeMetadata(MediaMetadataPatch(caption: "Première légende"), to: photo, core: core)
            try writeMetadata(MediaMetadataPatch(people: ["Jeanne"]), to: photo, core: core)

            let renamed = folder.appendingPathComponent("renamed.\(photo.pathExtension)")
            try FileManager.default.moveItem(at: photo, to: renamed)
            core.followRenames([SharedCore.Rename(from: photo.path, to: renamed.path)])

            let edited = try #require(MediaMetadataInspector.inspect(filePath: renamed.path))
            #expect(edited.caption == "Première légende")
            #expect(edited.people == ["Jeanne"])

            #expect(try core.undoMetadata().allSatisfy { $0.error == nil })
            MetadataCache.shared.invalidate(filePath: renamed.path)
            let afterFirstUndo = try #require(MediaMetadataInspector.inspect(filePath: renamed.path))
            #expect(afterFirstUndo.people == before.people)
            #expect(afterFirstUndo.caption == "Première légende")

            #expect(try core.undoMetadata().allSatisfy { $0.error == nil })
            MetadataCache.shared.invalidate(filePath: renamed.path)
            #expect(MediaMetadataInspector.inspect(filePath: renamed.path)?.caption == before.caption)
            #expect(!core.canUndoMetadata)
        }
    }

    @Test("Reports a stable code for a photo that no longer exists")
    func reportsFailures() throws {
        try inTemporaryFolder { folder in
            let core = makeSharedCore(in: folder)
            let edit = SharedCore.MetadataEdit(
                path: folder.appendingPathComponent("missing.jpg").path,
                patch: MediaMetadataPatch(caption: "x")
            )
            let outcomes = try core.applyMetadata([edit], undoGroup: "group")
            #expect(outcomes.first?.error?.code == "fileMissing")
        }
    }
}
