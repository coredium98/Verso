import Foundation
import Observation
import VersoMetadata

/// A face that waits for a name.
struct FaceToName: Equatable, Identifiable {
    let id: String
    let filePath: String
    let filename: String
    let relativeFolder: String
    let modifiedAtUnixMs: Int64
    let region: FaceRegion
    /// How much it looks like the others, or like the person.
    let score: Int
    let dismissKey: String
    /// The same for the copies of one picture. It ends with the path of the original.
    let copyGroup: String?
}

/// Faces that look like the same person.
struct FaceGroup: Equatable, Identifiable {
    /// A picture, with its copies.
    struct Tile: Equatable, Identifiable {
        let lead: FaceToName
        let faces: [FaceToName]
        var id: String { lead.id }
    }

    let id: String
    /// Who it probably is, or `nil` when nobody is known yet.
    let person: String?
    let faces: [FaceToName]
    let tiles: [Tile]
    var photoCount: Int { Set(faces.map(\.filePath)).count }

    init(id: String, person: String?, faces: [FaceToName]) {
        self.id = id
        self.person = person
        self.faces = faces
        var order: [String] = []
        var pictures: [String: [FaceToName]] = [:]
        for face in faces {
            let key = face.copyGroup ?? face.id
            if pictures[key] == nil { order.append(key) }
            pictures[key, default: []].append(face)
        }
        tiles = order.compactMap { key in
            guard let copies = pictures[key], let first = copies.first else { return nil }
            return Tile(lead: copies.first { key.hasSuffix($0.filePath) } ?? first, faces: copies)
        }
    }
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
        return open.person != nil || !name.trimmingCharacters(in: .whitespaces).isEmpty
    }

    /// Writes the name in the photos of the checked faces.
    func confirm() async {
        guard canConfirm, let open else { return }
        let person = open.person ?? name.trimmingCharacters(in: .whitespaces)
        let (chosen, others) = (open.faces.filter { checked.contains($0.id) }, open.faces.filter { !checked.contains($0.id) })
        let faces = chosen.map { face in
            var region = face.region
            region.name = person
            return FaceApprovalItemDTO(filePath: face.filePath, faceRegion: region)
        }
        let outcome = await editor.approve(faces) { $0.namedNotice(person, $1) }
        guard outcome.updatedCount > 0 else { return }
        // The faces left out are someone else.
        if open.person != nil { await dismiss(others) }
        close()
        read()
    }

    /// The checked faces are not this person, or do not matter.
    func reject() async {
        guard let open else { return }
        let chosen = open.faces.filter { checked.contains($0.id) }
        await dismiss(chosen.isEmpty ? open.faces : chosen)
        close()
        read()
    }

    private func dismiss(_ faces: [FaceToName]) async {
        guard !faces.isEmpty else { return }
        _ = try? await daemon.photoIndex.dismissSuggestions(faces.map(\.dismissKey))
    }

    // MARK: - Answer of the core

    private struct Analysis: Decodable {
        struct Face: Decodable {
            let id: String
            let dismissKey: String
            let filePath: String
            let filename: String
            let relativeFolder: String
            let modifiedAtUnixMs: Int64
            let faceRegion: FaceRegion
            let suggestedName: String?
            let confidence: Int?
            let similarityPct: Int?
            let visualDuplicateGroupID: String?

            var toName: FaceToName {
                FaceToName(
                    id: id, filePath: filePath, filename: filename, relativeFolder: relativeFolder,
                    modifiedAtUnixMs: modifiedAtUnixMs, region: faceRegion, score: confidence ?? similarityPct ?? 0,
                    dismissKey: dismissKey, copyGroup: visualDuplicateGroupID
                )
            }
        }

        struct Cluster: Decodable {
            let clusterID: String
            let faces: [Face]
        }

        let knownSuggestions: [Face]
        let unknownClusters: [Cluster]

        /// First the people that Verso recognizes, in the order of the core.
        var groups: [FaceGroup] {
            var people: [String] = []
            for name in knownSuggestions.compactMap(\.suggestedName) where !people.contains(name) { people.append(name) }
            let known = people.map { name in
                let faces = knownSuggestions.filter { $0.suggestedName == name }.map(\.toName)
                return FaceGroup(id: "known-\(name)", person: name, faces: faces)
            }
            return known + unknownClusters.map {
                FaceGroup(id: $0.clusterID, person: nil, faces: $0.faces.map(\.toName))
            }
        }
    }
}
