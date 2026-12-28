import Foundation
import Testing
@testable import VersoMetadata

/// Real shared core with an undo history inside `folder`.
func makeSharedCore(in folder: URL) -> SharedCore {
    SharedCore(undoDirectory: folder.appendingPathComponent("metadata-undo", isDirectory: true))
}

func writeMetadata(_ patch: MediaMetadataPatch, to file: URL, core: SharedCore) throws {
    let edit = SharedCore.MetadataEdit(path: file.path, patch: patch)
    let outcomes = try core.applyMetadata([edit], undoGroup: UUID().uuidString)
    #expect(outcomes.count == 1)
    #expect(outcomes.first?.error == nil, "\(String(describing: outcomes.first?.error))")
}
