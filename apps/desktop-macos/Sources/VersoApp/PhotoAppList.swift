import AppKit
import VersoSystem

/// The other apps of this Mac, as the person wants to see them. The menus read it without waiting.
@MainActor
@Observable
final class PhotoAppList {
    struct Entry: Decodable, Identifiable, Sendable {
        let id: String
        let name: String
        let isShown: Bool
    }

    private struct Answer: Decodable, Sendable {
        let apps: [Entry]
        let editorID: String?
        let newAppID: String?
    }

    private struct Installed: Encodable, Sendable {
        let apps: [PhotoApps.App]
        let looksForNew: Bool
    }

    private struct Shown: Encodable, Sendable {
        let appID: String
        let isShown: Bool
    }

    /// Sends `null`, which means no app, rather than nothing.
    private struct Chosen: Encodable, Sendable {
        let appID: String?

        enum CodingKeys: CodingKey { case appID }

        func encode(to encoder: any Encoder) throws {
            var values = encoder.container(keyedBy: CodingKeys.self)
            try values.encode(appID, forKey: .appID)
        }
    }

    private(set) var apps: [Entry] = []
    private(set) var editor: Entry?
    @ObservationIgnored private let folders: WatchedFolders

    init(folders: WatchedFolders) {
        self.folders = folders
    }

    /// Reads which apps are here. With `looksForNew`, gives the one that came since the last time.
    @discardableResult
    func read(looksForNew: Bool = false) async -> Entry? {
        let found = PhotoApps.installed(added: folders.state.photoApps.added)
        let request = Installed(apps: found, looksForNew: looksForNew)
        guard let answer: Answer = try? await folders.ask("arrangePhotoApps", request) else { return nil }
        apps = answer.apps
        editor = answer.apps.first { $0.id == answer.editorID }
        return answer.apps.first { $0.id == answer.newAppID }
    }

    /// Without an app, photos are not edited elsewhere.
    func edit(with id: String?) async {
        await change("choosePhotoEditor", Chosen(appID: id))
    }

    func show(_ id: String, _ isShown: Bool) async {
        await change("showPhotoApp", Shown(appID: id, isShown: isShown))
    }

    /// Keeps an app that the person found, unless macOS already gives it.
    func add(_ id: String) async {
        guard !apps.contains(where: { $0.id == id && $0.isShown }) else { return }
        await change("addPhotoApp", ["appID": id])
    }

    private func change(_ command: String, _ payload: some Encodable & Sendable) async {
        await folders.change(command, payload)
        await read()
    }
}
