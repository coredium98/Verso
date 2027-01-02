import AppKit
import Foundation
import Observation
import VersoMetadata

/// The names that the photos of a folder get, and what Verso renamed lately.
///
/// The shared core owns the settings and describes each subfolder. A choice shows at once, then the
/// answer of the core replaces it.
@MainActor
@Observable
final class OrganizeModel {
    enum Filter: CaseIterable {
        case all
        case custom
        case paused
    }

    enum Part: CaseIterable {
        case names
        case activity
    }

    private(set) var contents: NamingRules?
    var search = ""
    var filter = Filter.all
    /// The subfolder that the panel describes.
    var selection: String?
    /// What the panel shows.
    var part = Part.names
    var selectedActivity: NamingRules.Activity.ID?

    @ObservationIgnored private let daemon: DaemonController
    @ObservationIgnored private let fail: (any Error) -> Void
    @ObservationIgnored private var library: Observers<CoreJSON>.Observation?
    @ObservationIgnored private var lastChange: Task<Void, Never>?
    @ObservationIgnored private var changesLeft = 0
    /// The screen follows it: the folder can be known before it is opened.
    private var place: (rule: String?, subfolder: String?) = (nil, nil)
    /// The subfolders before a new one: it is chosen as soon as the core lists it.
    @ObservationIgnored private var known: Set<String>?

    init(daemon: DaemonController, fail: @escaping (any Error) -> Void) {
        self.daemon = daemon
        self.fail = fail
        library = daemon.libraryChanges.add { [weak self] in self?.follow($0) }
    }

    func close() {
        library?.cancel()
        library = nil
    }

    /// Shows a watched folder, or only one of its subfolders and those inside it.
    func open(_ ruleID: String?, _ subfolder: String?) {
        if contents?.rules.contains(where: { $0.id == ruleID }) != true { read() }
        guard place != (ruleID, subfolder) else { return }
        if place.rule != ruleID { (search, filter) = ("", .all) }
        place = (ruleID, subfolder)
        known = nil
        selection = subfolder
    }

    private func read() {
        Task {
            do {
                follow(try await daemon.folders.snapshot())
            } catch {
                fail(error)
            }
        }
    }

    /// An answer that only holds a part of the state is not for this screen.
    private func follow(_ snapshot: CoreJSON) {
        // A newer choice is on the screen: its own answer comes later.
        guard changesLeft == 0,
              let latest = try? JSONDecoder().decode(NamingRules.self, from: Data(snapshot.text.utf8)),
              latest != contents else { return }
        contents = latest
        guard let folder else { return }
        if let known, let new = folder.discoveredSubfolders.first(where: { !known.contains($0.id) }) {
            selection = new.id
            self.known = nil
        }
    }

    // MARK: - What is shown

    var folder: NamingRules.Folder? { contents?.rules.first { $0.id == place.rule } }
    var activity: [NamingRules.Activity] { contents?.recentActivity ?? [] }
    var chosenActivity: NamingRules.Activity? { activity.first { $0.id == selectedActivity } }

    /// The subfolder that the panel describes.
    var subfolder: NamingRules.Subfolder? {
        folder.flatMap { $0.namesSubfolders ? $0.discoveredSubfolders.first { $0.id == selection } : nil }
    }

    /// The subfolders of the open place, whatever is searched.
    var all: [NamingRules.Subfolder] {
        let subfolders = folder?.discoveredSubfolders ?? []
        guard let open = place.subfolder else { return subfolders }
        return subfolders.filter { $0.relativePath == open || $0.relativePath.hasPrefix(open + "/") }
    }

    var shown: [NamingRules.Subfolder] {
        let words = search.trimmingCharacters(in: .whitespaces)
        return all.filter { subfolder in
            let isKept = switch filter {
            case .all: true
            case .custom: !subfolder.own.isDefault
            case .paused: subfolder.own.isPaused
            }
            let names = [subfolder.relativePath, subfolder.effectivePrefix] + subfolder.knownPrefixes
            return isKept && (words.isEmpty || names.contains { $0.localizedStandardContains(words) })
        }
    }

    /// Off for the whole folder, the choices of the subfolders wait.
    var numbersNewPhotos: Bool { folder?.settings.isEnabled == true }

    /// The name that the next photo gets, if it gets one.
    func nextName(in subfolder: NamingRules.Subfolder) -> String? {
        numbersNewPhotos && !subfolder.own.isPaused ? subfolder.nextSequencePreview : nil
    }

    // MARK: - Settings

    func change(_ edit: (inout NamingRules.Settings) -> Void) {
        struct Request: Encodable, Sendable {
            let ruleID: String
            let settings: NamingRules.Settings

            private enum CodingKeys: CodingKey { case ruleID }

            func encode(to encoder: Encoder) throws {
                try settings.encode(to: encoder)
                var values = encoder.container(keyedBy: CodingKeys.self)
                try values.encode(ruleID, forKey: .ruleID)
            }
        }
        guard let position = contents?.rules.firstIndex(where: { $0.id == place.rule }), var folder else { return }
        edit(&folder.settings)
        guard folder != self.folder else { return }
        contents?.rules[position] = folder
        save("updateRule", Request(ruleID: folder.id, settings: folder.settings))
    }

    /// The name of the photos of a folder without subfolders. Another folder can be open when the field
    /// gives what was typed.
    func name(_ folder: NamingRules.Folder, _ prefix: String) {
        save("updateRule", ["ruleID": folder.id, "customPrefix": prefix])
    }

    /// `ruleID` is the open folder when it is not said.
    func change(_ relative: String, in ruleID: String? = nil, _ edit: (inout NamingRules.OwnSettings) -> Void) {
        struct Request: Encodable, Sendable {
            let ruleID: String
            let relativePath: String
            let own: NamingRules.OwnSettings

            private enum CodingKeys: CodingKey { case ruleID, relativePath }

            func encode(to encoder: Encoder) throws {
                try own.encode(to: encoder)
                var values = encoder.container(keyedBy: CodingKeys.self)
                try values.encode(ruleID, forKey: .ruleID)
                try values.encode(relativePath, forKey: .relativePath)
            }
        }
        guard let rule = contents?.rules.firstIndex(where: { $0.id == ruleID ?? place.rule }),
              let folder = contents?.rules[rule],
              let row = folder.discoveredSubfolders.firstIndex(where: { $0.id == relative }) else { return }
        var own = folder.discoveredSubfolders[row].own
        edit(&own)
        guard own != folder.discoveredSubfolders[row].own else { return }
        contents?.rules[rule].discoveredSubfolders[row].own = own
        save("setSubfolderOverride", Request(ruleID: folder.id, relativePath: relative, own: own))
    }

    func reset(_ relative: String) {
        guard let folder else { return }
        save("removeSubfolderOverride", ["ruleID": folder.id, "relativePath": relative])
    }

    func createSubfolder(_ name: String) {
        guard let folder else { return }
        known = Set(folder.discoveredSubfolders.map(\.id))
        save("createSubfolder", ["ruleID": folder.id, "folderName": name])
    }

    /// The next photos with this word in their name wait for the person again.
    func forgetFolder(of word: String) {
        guard let folder else { return }
        save("forgetInboxFolder", ["ruleID": folder.id, "word": word])
    }

    // MARK: - Activity

    func undo(_ activity: NamingRules.Activity) { save("undoRename", ["recordID": activity.id]) }

    func clearActivity() {
        selectedActivity = nil
        save("clearActivity", [String: String]())
    }

    /// One after the other, in the order of the person.
    private func save(_ command: String, _ payload: some Encodable & Sendable) {
        changesLeft += 1
        let previous = lastChange
        lastChange = Task {
            await previous?.value
            do {
                // The state that follows a change is published right after it.
                defer { changesLeft -= 1 }
                try await daemon.change(command, payload)
            } catch {
                daemon.folders.pushSnapshot()
                fail(error)
            }
        }
    }
}
