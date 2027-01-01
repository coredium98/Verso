import Foundation
import Observation
import VersoMetadata

/// A face that waits for a name.
struct FaceToName: Equatable, Identifiable, Decodable {
    let id: String
    let filePath: String
    let filename: String
    let relativeFolder: String
    let modifiedAtUnixMs: Int64
    let faceRegion: FaceRegion
    /// How much it looks like the others, or like the person.
    let score: Int
    /// Someone is recognized, and almost surely.
    let isSafe: Bool
    let dismissKey: String
}

/// Faces that look like the same person. The core puts them together.
struct FaceGroup: Equatable, Identifiable, Decodable {
    /// A picture with its copies, the original first.
    struct Tile: Equatable, Identifiable, Decodable {
        let lead: FaceToName
        let faces: [FaceToName]
        var id: String { lead.id }

        init(from decoder: any Decoder) throws {
            let list = try decoder.singleValueContainer()
            faces = try list.decode([FaceToName].self)
            guard let first = faces.first else {
                throw DecodingError.dataCorruptedError(in: list, debugDescription: "A picture without a face")
            }
            lead = first
        }
    }

    let id: String
    /// Who it probably is, or `nil` when nobody is known yet.
    let personName: String?
    let photoCount: Int
    let tiles: [Tile]
    var faces: [FaceToName] { tiles.flatMap(\.faces) }
}

/// The people of the open folder that wait for a name. The person always confirms.
@MainActor
@Observable
final class FaceReview {
    private(set) var groups: [FaceGroup] = []
    private(set) var isAnalyzing = false
    private(set) var openID: String?
    /// The faces to name, in the open group.
    private(set) var checked: Set<String> = []
    var name = ""

    var open: FaceGroup? { groups.first { $0.id == openID } }

    /// The person named or refused some faces.
    @ObservationIgnored let answers = Observers<Void>()
    @ObservationIgnored let names: NameSearch
    @ObservationIgnored private let daemon: DaemonController
    @ObservationIgnored private let editor: PhotoEditor
    @ObservationIgnored private var source: (ruleID: String, subfolder: String?)?
    @ObservationIgnored private var reading: Task<Void, Never>?

    init(daemon: DaemonController, editor: PhotoEditor, people: @escaping () -> [String]) {
        self.daemon = daemon
        self.editor = editor
        names = NameSearch(exports: daemon.exports, people: people)
    }

    /// The faces of an album come from many folders: nobody is proposed there.
    func choose(_ ruleID: String?, subfolder: String?) {
        guard source?.ruleID != ruleID || source?.subfolder != subfolder else { return }
        source = ruleID.map { ($0, subfolder) }
        groups = []
        close()
        read()
    }

    /// `looksFirst` also analyzes the photos that the background analysis did not reach yet.
    func read(looksFirst: Bool = false) {
        guard let source, looksFirst || !isAnalyzing else { return }
        reading?.cancel()
        isAnalyzing = looksFirst
        reading = Task {
            do {
                let answer = try await daemon.photoIndex.analyzePeople(
                    ruleID: source.ruleID, subfolder: source.subfolder, analyzeFirst: looksFirst
                )
                let found = try JSONDecoder().decode(Analysis.self, from: Data(answer.text.utf8))
                guard !Task.isCancelled else { return }
                groups = found.groups
                if open == nil { close() }
            } catch {
                // The person only waits for an answer after a click.
                if looksFirst, !Task.isCancelled { editor.fail(error) }
            }
            if !Task.isCancelled { isAnalyzing = false }
        }
    }

    /// The list "To do" finds the same groups. They are read once for both.
    func show(_ found: [FaceGroup]) {
        guard !isAnalyzing, found != groups else { return }
        reading?.cancel()
        groups = found
        if open == nil { close() }
    }

    func stop() { reading?.cancel() }

    func toggle(_ group: FaceGroup) {
        guard group.id != openID else { return close() }
        openID = group.id
        name = ""
        names.look(for: "")
        checkAll(group)
    }

    func checkAll(_ group: FaceGroup) { checked = Set(group.faces.map(\.id)) }

    func toggle(_ tile: FaceGroup.Tile) {
        let ids = Set(tile.faces.map(\.id))
        checked = ids.isSubset(of: checked) ? checked.subtracting(ids) : checked.union(ids)
    }

    private func close() {
        openID = nil
        checked = []
        name = ""
    }

    var canConfirm: Bool {
        guard let open, !checked.isEmpty, !editor.isBusy else { return false }
        return open.personName != nil || !name.trimmingCharacters(in: .whitespaces).isEmpty
    }

    /// Writes the name in the photos of the checked faces.
    func confirm() async {
        guard canConfirm, let open else { return }
        let person = open.personName ?? name.trimmingCharacters(in: .whitespaces)
        let (chosen, others) = (open.faces.filter { checked.contains($0.id) }, open.faces.filter { !checked.contains($0.id) })
        let faces = chosen.map { face in
            var region = face.faceRegion
            region.name = person
            return FaceApprovalItemDTO(filePath: face.filePath, faceRegion: region)
        }
        let outcome = await editor.approve(faces) { $0.namedNotice(person, $1) }
        guard outcome.updatedCount > 0 else { return }
        // The faces left out are someone else.
        if open.personName != nil { await dismiss(others) }
        finish()
    }

    /// The checked faces are not this person, or do not matter.
    func reject() async {
        guard let open else { return }
        let chosen = open.faces.filter { checked.contains($0.id) }
        await dismiss(chosen.isEmpty ? open.faces : chosen)
        finish()
    }

    private func finish() {
        close()
        read()
        answers.send(())
    }

    private func dismiss(_ faces: [FaceToName]) async {
        guard !faces.isEmpty else { return }
        _ = try? await daemon.photoIndex.dismissSuggestions(faces.map(\.dismissKey))
    }

    private struct Analysis: Decodable {
        let groups: [FaceGroup]
    }
}
