import AppKit
import Foundation
import VersoMetadata
import VersoSystem

/// Connects the interface and the menus to the shared core and to the services of macOS.
@MainActor
final class DaemonController {
    let folders: WatchedFolders
    let photos: PhotoController
    let photoIndex: PhotoIndexController
    let drafts: PhotoDrafts
    let describer: Describer
    let exports: ExportController
    let applePhotos: ApplePhotosController
    let automaticBackup: AutomaticBackup
    let contactYears: ContactYears
    let photoApps: PhotoAppList

    let stateChanges = Observers<Void>()
    /// The folders and the albums after each change, whoever asked for it.
    let libraryChanges = Observers<CoreJSON>()
    /// The menus read it without waiting.
    private(set) var steps = ActionSteps()
    let stepChanges = Observers<Void>()
    private var stepsReading: Task<Void, Never>?

    /// Rust core shared with the Windows app. The only writer of photo metadata.
    private let core: SharedCore

    init(directory: URL = DaemonController.supportDirectory, language: String = MacLanguage.current) {
        let core = SharedCore(directory: directory, language: language)
        // The settings may come from another Mac, or from before a change in System Settings.
        _ = try? core.callJSON("setLanguage", ["language": language])
        let folders = WatchedFolders(core: core)
        self.core = core
        self.folders = folders
        photos = PhotoController(core: core, folders: folders)
        photoIndex = PhotoIndexController(core: core) { folders.state.folders }
        let drafts = PhotoDrafts(folders: folders)
        self.drafts = drafts
        let describer = Describer(folders: folders)
        self.describer = describer
        exports = ExportController(core: core, folders: folders)
        applePhotos = ApplePhotosController(core: core)
        automaticBackup = AutomaticBackup(folders: folders)
        contactYears = ContactYears(core: core, folders: folders)
        photoApps = PhotoAppList(folders: folders)

        folders.onStateChange = { [stateChanges] state in
            if !state.showMenuBarExtra {
                // Without its menu bar icon, the app must stay reachable in the Dock.
                NSApp.setActivationPolicy(.regular)
            }
            stateChanges.send(())
        }
        folders.onSnapshot = { [libraryChanges] in libraryChanges.send($0) }
        folders.onFilesChange = { [photoIndex] in photoIndex.look(at: $0) }
        folders.onAnswer = { [libraryChanges] in libraryChanges.send($0) }
        // A text follows its photos when they are renamed or moved.
        libraryChanges.add { _ in Task { await drafts.reload() } }
        Task { await drafts.reload() }
        Task { await describer.read() }
        stateChanges.add { [weak self] in self?.readSteps() }
        libraryChanges.add { [weak self] _ in self?.readSteps() }
        photos.edits.add { [weak self] _ in self?.readSteps() }
        readSteps()
        photoIndex.start()
        contactYears.start()
    }

    private static var supportDirectory: URL {
        let folders = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)
        let support = folders.first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support")
        return support.appendingPathComponent("Verso", isDirectory: true)
    }

    func shutdown() {
        automaticBackup.stop()
        contactYears.stop()
        photos.stop()
        photoIndex.stop()
        folders.stop()
    }

    /// Without a window, only the icon in the menu bar stays.
    func hideFromDockWhenIdle() {
        // The window that closes is still visible now.
        Task {
            guard folders.state.showMenuBarExtra,
                  !NSApp.windows.contains(where: { $0.isVersoWindow && ($0.isVisible || $0.isMiniaturized) })
            else { return }
            NSApp.setActivationPolicy(.accessory)
        }
    }

    var language: String { folders.state.uiLanguage }

    /// A change that a person waits for: a refusal of the core is thrown.
    @discardableResult
    func change(_ command: String, _ payload: some Encodable & Sendable) async throws -> CoreJSON {
        let json = String(decoding: try JSONEncoder().encode(payload), as: UTF8.self)
        let answer = try await folders.forwardChange(command, payload: json)
        folders.pushSnapshot()
        return answer
    }

    /// Suggestions that must not come back, unless the person takes the answer back. `completesLast` is for
    /// an answer that is part of the action just before: one undo then takes both back.
    func refuse(_ keys: [String], completesLast: Bool = false) async throws {
        struct Refusal: Encodable, Sendable {
            let keys: [String]
            let completesLast: Bool
        }
        guard !keys.isEmpty else { return }
        try await change("dismissAISuggestions", Refusal(keys: keys, completesLast: completesLast))
        photoIndex.dismissals.send(())
    }

    /// Reverts the most recent action, whatever it changed.
    func undoLatestAction() async throws -> ReplayedAction { try await replay("undoLatest") }

    /// Does again the action that was undone last.
    func redoLatestAction() async throws -> ReplayedAction { try await replay("redoLatest") }

    private func replay(_ command: String) async throws -> ReplayedAction {
        enum Kind: String, Decodable, Sendable { case none, state, photos }
        struct Answer: Decodable, Sendable {
            let kind: Kind
            let outcomes: [SharedCore.FileOutcome]?
        }
        defer { readSteps() }
        let answer: Answer = try await folders.ask(command, [String: String]())
        // The same action can also have made an album.
        if answer.kind == .photos { folders.pushSnapshot() }
        return switch answer.kind {
        case .none: .nothing
        case .state: .library(WatchedLibrary.read(try await folders.readAgain()))
        case .photos: .photos(await photos.show(answer.outcomes ?? []))
        }
    }

    private func readSteps() {
        stepsReading?.cancel()
        stepsReading = Task { [weak self] in
            let latest: ActionSteps? = try? await self?.folders.ask("steps", [String: String]())
            guard let self, let latest, !Task.isCancelled, latest != steps else { return }
            steps = latest
            stepChanges.send(())
        }
    }

    /// Waits for what is being written in the photos.
    func finishChanges() async {
        await photos.finish()
        await folders.finishChanges()
    }

    // MARK: - Voice

    /// Listens to the story of a photo. Returns whether the voice will stay beside it.
    func startStory(language: String, photo: String?) async throws -> Bool {
        _ = await finishStory()
        // Nothing can be added beside protected originals.
        let recorded = folders.state.masterFilesLocked ? nil : photo
        return try await VoiceStoryController.shared.startDictation(language: language, recordingFor: recorded)
    }

    /// Stops listening, then keeps the voice.
    func finishStory() async -> VoiceDictationStopResultDTO {
        let story = VoiceStoryController.shared.stopDictation()
        var isVoiceKept = false
        if let photo = story.photo {
            do {
                if let recording = try await story.recording() {
                    isVoiceKept = await folders.keepVoice(recording, beside: photo)
                }
            } catch {
                await folders.change("reportProblem", ["detail": error.localizedDescription])
            }
        }
        return VoiceDictationStopResultDTO(transcript: story.transcript, isVoiceKept: isVoiceKept)
    }

    // MARK: - Folders

    /// Asks for folders to watch. Returns the last one.
    @discardableResult
    func pickAndAddFolder(targetMode: WatchedFolders.TargetMode = .subfolders) async -> String? {
        let panel = NSOpenPanel.forFolders(prompt: AppText(language: language).watchFolder)
        panel.allowsMultipleSelection = true
        // The first time, the photos are most often there.
        if folders.state.folders.isEmpty {
            panel.directoryURL = FileManager.default.urls(for: .picturesDirectory, in: .userDomainMask).first
        }

        guard await panel.ask() else { return nil }
        return await addFolders(panel.urls, targetMode: targetMode)
    }

    @discardableResult
    func addFolders(_ urls: [URL], targetMode: WatchedFolders.TargetMode = .subfolders) async -> String? {
        let added = await folders.add(urls, targetMode: targetMode)
        if added != nil {
            photoIndex.start()
        }
        return added
    }

    func reauthorizeFolder(_ id: String) async {
        guard let folder = folders.folder(id) else { return }
        let panel = NSOpenPanel.forFolders(prompt: AppText(language: language).grantAccess)
        panel.canCreateDirectories = false
        panel.directoryURL = folder.url

        guard await panel.ask(), let url = panel.url else { return }
        await folders.reopen(id, at: url)
        photoIndex.start()
    }

    func togglePause() async {
        await folders.change("setGlobalPause", ["paused": !folders.state.isGloballyPaused])
    }

    func toggleMenuBarExtra() async {
        await folders.change("setShowMenuBarExtra", ["visible": !folders.state.showMenuBarExtra])
    }

    func revealInFinder(path: String) {
        let url = URL(fileURLWithPath: path)
        var isDir: ObjCBool = false
        if FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir) {
            if isDir.boolValue {
                NSWorkspace.shared.open(url)
            } else {
                NSWorkspace.shared.activateFileViewerSelecting([url])
            }
        }
    }
}
