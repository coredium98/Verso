import Foundation
import ServiceManagement
import VersoMetadata

/// The watched folders, as the app around the interface sees them.
///
/// The shared core owns their settings, their history and every rename. This class adds what only
/// macOS can do: keep the permission to open a folder, report what changes in it, and start Verso
/// at login.
@MainActor
public final class WatchedFolders {
    public enum TargetMode: String, Codable, Sendable {
        case subfolders
        case directFolder
    }

    public struct Folder: Decodable, Identifiable, Sendable {
        public let id: String
        public let path: String
        public let isEnabled: Bool
        public let targetMode: TargetMode
        public let customPrefix: String
        public let includeNestedSubfolders: Bool
        let bookmarkData: Data?

        public var url: URL { URL(fileURLWithPath: path, isDirectory: true) }
        public var name: String { url.lastPathComponent }
    }

    /// The colour of buttons, selections and links, in the order of System Settings.
    public enum AccentColor: String, Codable, CaseIterable, Sendable {
        /// Follows macOS.
        case system
        case blue
        case purple
        case pink
        case red
        case orange
        case yellow
        case green
        case graphite
    }

    public enum TextScale: String, Codable, Sendable {
        case normal
        case large
    }

    /// How the person likes the app to look and behave.
    public struct Preferences: Decodable, Sendable {
        public fileprivate(set) var accentColor = AccentColor.system
        public fileprivate(set) var textScale = TextScale.normal
        public fileprivate(set) var checksForUpdates = true
    }

    /// What the person decided about the other apps of this Mac.
    public struct PhotoApps: Decodable, Sendable {
        /// The apps that macOS does not give for photos.
        public fileprivate(set) var added: [String] = []
    }

    public struct State: Decodable, Sendable {
        public fileprivate(set) var isGloballyPaused = false
        public fileprivate(set) var launchAtLoginEnabled = false
        public fileprivate(set) var showMenuBarExtra = true
        public fileprivate(set) var uiLanguage = "fr"
        public fileprivate(set) var preferences = Preferences()
        public fileprivate(set) var masterFilesLocked = false
        public fileprivate(set) var photoApps = PhotoApps()
        public fileprivate(set) var folders: [Folder] = []
    }

    public private(set) var state = State()
    /// Called when the settings or the history changed.
    public var onStateChange: (State) -> Void = { _ in }
    /// Receives everything the interface shows, after a change that it did not ask for.
    public var onSnapshot: (CoreJSON) -> Void = { _ in }
    /// Receives the answer of each command that changed something.
    public var onAnswer: (CoreJSON) -> Void = { _ in }

    /// Files that arrived, changed or left.
    public var onFilesChange: ([String]) -> Void = { _ in }

    private let core: SharedCore
    private let watcher = DirectoryTreeWatcher(latencySeconds: 0.35)
    private var startedReads = 0
    private var shownRead = 0
    private var watchedPaths: [String] = []
    private var openedFolders: [String: URL] = [:]
    /// Waits for its turn: the core sorts one group of changes at a time.
    private var changes: Set<DirectoryTreeWatcher.Change> = []
    private var isLookDue = false
    private var sorting: Task<Void, Never>?
    private var nextLook: Task<Void, Never>?
    private var snapshotPush: Task<Void, Never>?

    public init(core: SharedCore) {
        self.core = core
        state = (try? core.call("hostState", Nothing())) ?? State()
        openFolders()
        watch()
        catchUp()
    }

    public func stop() {
        snapshotPush?.cancel()
        nextLook?.cancel()
        sorting?.cancel()
        watcher.stop()
        for url in openedFolders.values {
            url.stopAccessingSecurityScopedResource()
        }
        openedFolders.removeAll()
    }

    public func folder(_ id: String?) -> Folder? {
        state.folders.first { $0.id == id }
    }

    // MARK: - Commands

    /// Sends a command of the interface to the core. `payload` is its JSON text.
    public func forward(_ command: String, payload: String) async throws -> CoreJSON {
        try await core.inBackground { try $0.call(command, json: payload) }
    }

    /// Same as `forward`, for a command that changes the settings, the history or names.
    public func forwardChange(_ command: String, payload: String) async throws -> CoreJSON {
        let answer: Result<CoreJSON, any Error>
        do {
            answer = .success(try await forward(command, payload: payload))
        } catch {
            answer = .failure(error)
        }
        await refresh()
        let result = try answer.get()
        onAnswer(result)
        return result
    }

    /// Asks the core something that changes nothing.
    public func ask<Answer: Decodable & Sendable>(
        _ command: String,
        _ payload: some Encodable & Sendable
    ) async throws -> Answer {
        try await core.inBackground { try $0.call(command, payload) }
    }

    /// A change that comes from a menu: the interface learns about it.
    public func change(_ command: String, _ payload: some Encodable & Sendable) async {
        await send(command, payload)
        await refresh()
        pushSnapshot()
    }

    public func snapshot() async throws -> CoreJSON {
        await readLoginItem()
        return try await forward("getSnapshot", payload: "{}")
    }

    /// Waits for the change that is running, so that quitting never stops it in the middle.
    public func finishChanges() async {
        await send("finishChanges", Nothing())
    }

    /// Reads everything again after a change that the core made by itself.
    public func readAgain() async throws -> CoreJSON {
        await refresh()
        let latest = try await snapshot()
        onAnswer(latest)
        return latest
    }

    public func pushSnapshot() {
        snapshotPush?.cancel()
        snapshotPush = Task { [weak self] in
            guard let snapshot = try? await self?.snapshot(), !Task.isCancelled else { return }
            self?.onSnapshot(snapshot)
        }
    }

    public func setLaunchAtLogin(_ enabled: Bool) async throws {
        if enabled {
            try SMAppService.mainApp.register()
        } else {
            try await SMAppService.mainApp.unregister()
        }
        await readLoginItem()
    }

    /// The person can also change it in System Settings.
    private func readLoginItem() async {
        let isEnabled = SMAppService.mainApp.status == .enabled
        guard isEnabled != state.launchAtLoginEnabled else { return }
        await send("setLaunchAtLogin", ["enabled": isEnabled])
        await refresh()
    }

    /// Puts a recording beside its photo. When it fails, the interface says why.
    public func keepVoice(_ recording: URL, beside photo: String) async -> Bool {
        let request = ["photo": photo, "recording": recording.path]
        let isKept: Bool? = try? await core.inBackground { try $0.call("keepVoice", request) }
        guard isKept == true else {
            pushSnapshot()
            return false
        }
        try? FileManager.default.removeItem(at: recording)
        return true
    }

    /// Starts the backup when it is time. True when the person has something new to read.
    public func backUpIfDue() async -> Bool {
        let hasNews: Bool? = try? await core.inBackground { try $0.call("backUpIfDue", Optional<Int>.none) }
        return hasNews == true
    }

    /// Lets the person eject the disk of the backup.
    public func releaseBackupDisk(_ disk: URL) async {
        await send("releaseBackupDisk", disk.path)
    }

    private func send(_ command: String, _ payload: some Encodable & Sendable) async {
        _ = try? await core.inBackground { try $0.callJSON(command, payload) }
    }

    /// Learns what a command changed.
    private func refresh() async {
        startedReads += 1
        let read = startedReads
        let latest: State? = try? await core.inBackground { try $0.call("hostState", Nothing()) }
        // Two reads can end in the other order.
        guard let latest, read > shownRead else { return }
        shownRead = read
        state = latest
        let ids = Set(latest.folders.map(\.id))
        for (id, url) in openedFolders where !ids.contains(id) {
            url.stopAccessingSecurityScopedResource()
            openedFolders[id] = nil
        }
        watch()
        onStateChange(latest)
    }

    // MARK: - Permissions

    /// Starts watching folders that the person chose or dropped. Returns the last one.
    public func add(_ urls: [URL], targetMode: TargetMode = .subfolders) async -> String? {
        struct Request: Encodable {
            let path: String
            let targetMode: TargetMode
            let bookmarkData: Data?
        }
        var added: String?
        for url in urls {
            let isOpened = url.startAccessingSecurityScopedResource()
            let request = Request(path: url.path, targetMode: targetMode, bookmarkData: Self.bookmark(url))
            let id: String?? = try? await core.inBackground { try $0.call("addFolder", request) }
            if let id = id ?? nil {
                keepOpen(url, id: id, isOpened: isOpened)
                added = id
            } else if isOpened {
                url.stopAccessingSecurityScopedResource()
            }
        }
        await refresh()
        pushSnapshot()
        return added
    }

    /// Opens a folder again after the person chose it, at the same place or at a new one.
    public func reopen(_ id: String, at url: URL) async {
        let isOpened = url.startAccessingSecurityScopedResource()
        await send("dismissError", Nothing())
        await send("saveFolderAccess", FolderAccess(ruleID: id, path: url.path, bookmarkData: Self.bookmark(url)))
        keepOpen(url, id: id, isOpened: isOpened)
        // Events of a folder that could not be opened need a new start.
        watchedPaths = []
        await refresh()
    }

    private struct FolderAccess: Encodable {
        let ruleID: String
        var path: String?
        let bookmarkData: Data?
    }

    private func keepOpen(_ url: URL, id: String, isOpened: Bool) {
        guard isOpened else { return }
        openedFolders.updateValue(url, forKey: id)?.stopAccessingSecurityScopedResource()
    }

    private func openFolders() {
        for folder in state.folders {
            var isStale = false
            guard let bookmark = folder.bookmarkData,
                  let url = try? URL(
                      resolvingBookmarkData: bookmark,
                      options: [.withSecurityScope],
                      bookmarkDataIsStale: &isStale
                  ) else { continue }
            keepOpen(url, id: folder.id, isOpened: url.startAccessingSecurityScopedResource())
            if isStale, let renewed = Self.bookmark(url) {
                let access = FolderAccess(ruleID: folder.id, bookmarkData: renewed)
                _ = try? core.callJSON("saveFolderAccess", access)
            }
        }
    }

    private static func bookmark(_ url: URL) -> Data? {
        try? url.bookmarkData(options: [.withSecurityScope])
    }

    // MARK: - Changes on the disk

    private func watch() {
        // On pause too: a name given in the Finder is never lost.
        let paths = state.folders.map(\.path)
        guard paths != watchedPaths else { return }
        watchedPaths = paths
        watcher.watch(paths) { [weak self] changes in
            Task { @MainActor [weak self] in
                self?.changes.formUnion(changes)
                self?.sortChangedFolders()
            }
        }
    }

    /// Names can have changed while Verso was closed. What changes from now on waits for its turn.
    private func catchUp() {
        sorting = Task { [weak self] in
            await self?.send("catchUp", Nothing())
            guard let self, !Task.isCancelled else { return }
            sorting = nil
            pushSnapshot()
            sortChangedFolders()
        }
    }

    private func sortChangedFolders() {
        guard sorting == nil, isLookDue || !changes.isEmpty else { return }
        let changes = Array(self.changes)
        self.changes = []
        isLookDue = false
        sorting = Task { [weak self, core] in
            let wait: Int?? = try? await core.inBackground { core in
                try changes.isEmpty
                    ? core.call("lookAgain", Nothing())
                    : core.call("diskChanged", changes)
            }
            guard let self, !Task.isCancelled else { return }
            sorting = nil
            planNextLook(after: wait ?? nil)
            await refresh()
            pushSnapshot()
            if !changes.isEmpty { onFilesChange(changes.map(\.path)) }
            sortChangedFolders()
        }
    }

    /// Some files were still being copied.
    private func planNextLook(after milliseconds: Int?) {
        nextLook?.cancel()
        nextLook = nil
        guard let milliseconds else { return }
        nextLook = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(milliseconds))
            guard let self, !Task.isCancelled else { return }
            isLookDue = true
            sortChangedFolders()
        }
    }
}

/// The payload of commands that need none.
private struct Nothing: Encodable, Sendable {}
