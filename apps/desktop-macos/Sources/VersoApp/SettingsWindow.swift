import AppKit
import SwiftUI
import VersoMetadata
import VersoSystem

/// The settings window of macOS: one tab for each subject, and every change applies at once.
@MainActor
final class SettingsWindowController: NSObject, NSWindowDelegate {
    private let daemon: DaemonController
    private let windowController: MainWindowController
    let model: SettingsModel
    private(set) var window: NSWindow?
    private var tabs: NSTabViewController?
    private var shownLanguage = ""

    init(daemon: DaemonController, windowController: MainWindowController) {
        self.daemon = daemon
        self.windowController = windowController
        model = SettingsModel(daemon: daemon)
        super.init()
        daemon.stateChanges.add { [weak self] in self?.showState() }
        daemon.libraryChanges.add { [weak self] _ in
            guard let self, window != nil else { return }
            Task { await self.model.followContacts() }
        }
        daemon.automaticBackup.looks.add { [weak self] in
            guard let self, window != nil else { return }
            Task { await self.model.followBackup() }
        }
    }

    func show() {
        NSApp.setActivationPolicy(.regular)
        if window == nil { makeWindow() }
        Task { await model.readStatistics() }
        Task { await model.followBackup() }
        Task { await model.readContacts() }
        Task { await model.describer.read() }
        Task { await model.photoApps.read() }
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    /// Shows the backup, and starts it.
    func backUp() {
        show()
        if let position = SettingsPane.allCases.firstIndex(of: .protection) { tabs?.selectedTabViewItemIndex = position }
        Task { await model.backUp() }
    }

    /// Creates the window without showing it yet.
    func makeWindow() {
        let tabs = NSTabViewController()
        tabs.tabStyle = .toolbar
        for pane in SettingsPane.allCases {
            let page = NSHostingController(rootView: SettingsPaneView(pane: pane, model: model) { [weak self] in
                self?.windowController.checkForUpdates()
            }.readable())
            page.sizingOptions = .preferredContentSize
            let item = NSTabViewItem(viewController: page)
            item.identifier = pane.rawValue
            item.image = pane.symbol.image()
            tabs.addTabViewItem(item)
        }
        let window = NSWindow(contentViewController: tabs)
        window.identifier = .settings
        // Like in the other apps, settings do not go in the Dock.
        window.styleMask = [.titled, .closable]
        window.toolbarStyle = .preference
        window.isReleasedWhenClosed = false
        window.delegate = self
        self.tabs = tabs
        self.window = window
        showState()
        window.center()
        window.setFrameAutosaveName("VersoSettingsFrame")
    }

    /// The person can come back from System Settings with another answer, or connect a disk.
    func windowDidBecomeKey(_ notification: Notification) {
        model.readAccess()
        Task { await model.followBackup() }
        Task { await model.photoApps.read() }
    }

    func windowWillClose(_ notification: Notification) {
        window = nil
        tabs = nil
        daemon.hideFromDockWhenIdle()
    }

    /// Follows the settings, which menus and the core can change too.
    private func showState() {
        model.state = daemon.folders.state
        guard let tabs else { return }
        for (item, pane) in zip(tabs.tabViewItems, SettingsPane.allCases) {
            item.label = pane.title(model.text)
            // A tab view controller gives the title of the open tab to its window.
            item.viewController?.title = item.label
        }
        window?.title = tabs.tabViewItems[tabs.selectedTabViewItemIndex].label
    }
}

enum SettingsPane: String, CaseIterable {
    case general
    case photos
    case apps
    case protection
    case updates

    var symbol: Symbol {
        switch self {
        case .general: .gearshape
        case .photos: .sparkles
        case .apps: .appBadgeCheckmark
        case .protection: .lockShield
        case .updates: .arrowDownCircle
        }
    }

    func title(_ text: AppText) -> String {
        switch self {
        case .general: text.general
        case .photos: text.analysis
        case .apps: text.apps
        case .protection: text.protection
        case .updates: text.updates
        }
    }
}

/// What the person allows, in their words. Dictation is one thing, even if macOS asks two questions.
enum Permission: CaseIterable {
    case photos
    case contacts
    case dictation

    var parts: [PrivacyAccess] {
        switch self {
        case .photos: [.photos]
        case .contacts: [.contacts]
        case .dictation: [.microphone, .speech]
        }
    }
}

/// What the settings window shows, and the changes it asks for.
@MainActor
@Observable
final class SettingsModel {
    struct Statistics: Decodable {
        let indexedPhotoCount: Int
        let indexedFaceCount: Int
        let dismissedSuggestionCount: Int
        let databaseSizeBytes: Int64
    }

    var state: WatchedFolders.State
    private(set) var statistics: Statistics?
    private(set) var isWorking = false
    private(set) var exportedPhotoCount: Int?
    private(set) var backup: BackupStatus?
    private(set) var contacts: ContactList?
    var access: [PrivacyAccess: PrivacyAccess.Status] = [:]
    private(set) var waitingAccess: Set<PrivacyAccess> = []
    var problem: String?

    @ObservationIgnored private let daemon: DaemonController
    @ObservationIgnored private var isFollowingBackup = false

    init(daemon: DaemonController) {
        self.daemon = daemon
        state = daemon.folders.state
        readAccess()
    }

    var describer: Describer { daemon.describer }
    var photoApps: PhotoAppList { daemon.photoApps }
    var text: AppText { AppText(language: state.uiLanguage) }

    func change(_ command: String, _ payload: some Encodable & Sendable) {
        Task { await daemon.folders.change(command, payload) }
    }

    func setLaunchAtLogin(_ isEnabled: Bool) {
        Task {
            do {
                try await daemon.folders.setLaunchAtLogin(isEnabled)
            } catch {
                problem = error.localizedDescription
            }
            daemon.folders.pushSnapshot()
        }
    }

    func readAccess() {
        access = Dictionary(uniqueKeysWithValues: PrivacyAccess.allCases.map { ($0, $0.status) })
    }

    /// macOS can take a while to show its question. Until the answer, another click does nothing.
    func ask(for kind: PrivacyAccess, question: (PrivacyAccess) async -> Void = { await $0.ask() }) async {
        guard waitingAccess.insert(kind).inserted else { return }
        await question(kind)
        waitingAccess.remove(kind)
        readAccess()
        if kind == .contacts { await daemon.contactYears.updateIfOpened() }
    }

    func status(of permission: Permission) -> PrivacyAccess.Status {
        let answers = permission.parts.map { access[$0] ?? .notAsked }
        if answers.contains(.refused) { return .refused }
        return answers.allSatisfy { $0 == .allowed } ? .allowed : .notAsked
    }

    /// One click asks for everything that this needs. A refusal stops there.
    func askEverything(for permission: Permission, question: (PrivacyAccess) async -> Void = { await $0.ask() }) async {
        for part in permission.parts where status(of: permission) == .notAsked && access[part] != .allowed {
            await ask(for: part, question: question)
        }
    }

    func readStatistics() async {
        await work { try await $0.photoIndex.stats() }
    }

    func clearAnalysis() async {
        await work { try await $0.photoIndex.clear() }
    }

    /// The same Undo takes it back.
    func restoreSuggestions() async {
        await work {
            try await $0.change("restoreSuggestions", [String: String]())
            return try await $0.photoIndex.stats()
        }
    }

    func exportInventory() async {
        exportedPhotoCount = nil
        isWorking = true
        defer { isWorking = false }
        do {
            let result = try await daemon.exports.exportInventory()
            exportedPhotoCount = result.cancelled ? nil : result.photoCount
        } catch {
            problem = error.localizedDescription
        }
    }

    // MARK: - Contacts

    func readContacts() async {
        await changeContacts { try await $0.folders.forward("getContactList", payload: "{}") }
    }

    /// The years can change while the window is open. What the last file added stays on screen.
    func followContacts() async {
        let before = contacts
        await readContacts()
        if contacts?.count == before?.count { contacts?.addedCount = before?.addedCount }
    }

    func importContacts() async {
        await changeContacts { try await $0.exports.importContacts() }
        if let contacts { daemon.contactYears.tell(contacts) }
    }

    func clearContacts() async {
        await changeContacts { try await $0.folders.forward("clearContacts", payload: "{}") }
        daemon.folders.pushSnapshot()
    }

    private func changeContacts(_ answer: (DaemonController) async throws -> CoreJSON) async {
        do {
            contacts = try JSONDecoder().decode(ContactList.self, from: Data(try await answer(daemon).text.utf8))
        } catch {
            problem = error.localizedDescription
        }
    }

    // MARK: - Backup

    func chooseBackupFolder() async {
        await changeBackup { try await $0.exports.chooseBackupFolder() }
    }

    func startBackup(checkEverything: Bool = false) async {
        await changeBackup {
            try await $0.folders.forward("startBackup", payload: #"{"checkEverything":\#(checkEverything)}"#)
        }
        await followBackup()
    }

    /// The first time, the person chooses the disk, and the backup starts at once.
    func backUp() async {
        await readBackup()
        if backup?.folder == nil { await chooseBackupFolder() }
        guard let backup, backup.folder != nil, backup.isConnected, backup.progress == nil else { return }
        await startBackup()
    }

    func setBackupOptions(isAutomatic: Bool, includesCloud: Bool) async {
        let options = #"{"isAutomatic":\#(isAutomatic),"includesCloud":\#(includesCloud)}"#
        await changeBackup { try await $0.folders.forward("setBackupOptions", payload: options) }
    }

    func findLostPhotos() async throws -> LostPhotos {
        let found = try await daemon.folders.forward("findLostPhotos", payload: "{}")
        return try JSONDecoder().decode(LostPhotos.self, from: Data(found.text.utf8))
    }

    func restorePhotos(of moments: Set<String>) async {
        await changeBackup {
            let payload = String(decoding: try JSONEncoder().encode(["moments": moments.sorted()]), as: UTF8.self)
            return try await $0.folders.forward("restorePhotos", payload: payload)
        }
        await followBackup()
    }

    func restoreEverything() async {
        await changeBackup { try await $0.exports.restoreEverything() }
        await followBackup()
    }

    /// The albums and the settings of the folders, even from another computer.
    func restoreSettings() async {
        await changeBackup {
            let answer = try await $0.folders.forwardChange("restoreSettings", payload: "{}")
            $0.folders.pushSnapshot()
            return answer
        }
    }

    func show(folder: String) {
        daemon.revealInFinder(path: folder)
    }

    func stopBackup() async {
        await changeBackup { try await $0.folders.forward("stopBackup", payload: "{}") }
    }

    /// Reads how the backup is, until it ends. The Mac stays awake meanwhile.
    func followBackup() async {
        guard !isFollowingBackup else { return }
        isFollowingBackup = true
        defer { isFollowingBackup = false }
        await readBackup()
        guard backup?.progress != nil else { return }
        let activity = ProcessInfo.processInfo.beginActivity(options: .userInitiated, reason: "Backup")
        defer { ProcessInfo.processInfo.endActivity(activity) }
        while backup?.progress != nil {
            try? await Task.sleep(for: .milliseconds(400))
            await readBackup()
        }
    }

    private func readBackup() async {
        await changeBackup { try await $0.folders.forward("getBackupStatus", payload: "{}") }
    }

    private func changeBackup(_ answer: (DaemonController) async throws -> CoreJSON) async {
        do {
            let status = Data(try await answer(daemon).text.utf8)
            backup = try JSONDecoder().decode(BackupStatus.self, from: status)
        } catch {
            problem = error.localizedDescription
        }
    }

    private func work(_ answer: (DaemonController) async throws -> CoreJSON) async {
        isWorking = true
        defer { isWorking = false }
        do {
            statistics = try JSONDecoder().decode(Statistics.self, from: Data(try await answer(daemon).text.utf8))
        } catch {
            problem = error.localizedDescription
        }
    }
}
