import Foundation
import Testing
@testable import VersoMetadata

/// Real shared core with its undo history and photo index inside `folder`.
func makeSharedCore(in folder: URL) -> SharedCore {
    SharedCore(directory: folder, language: "en")
}

func writeMetadata(_ patch: MediaMetadataPatch, to file: URL, core: SharedCore) throws {
    let edit = SharedCore.MetadataEdit(path: file.path, patch: patch)
    let outcomes = try core.applyMetadata([edit], undoGroup: UUID().uuidString)
    #expect(outcomes.count == 1)
    #expect(outcomes.first?.error == nil, "\(String(describing: outcomes.first?.error))")
}
