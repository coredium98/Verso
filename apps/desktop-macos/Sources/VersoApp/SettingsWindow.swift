import AppKit
import SwiftUI
import VersoMetadata
import VersoSystem

/// The settings window of macOS: one tab for each subject, and every change applies at once.
@MainActor
final class SettingsWindowController: NSObject, NSWindowDelegate {
    private let daemon: DaemonController
    private let windowController: WebWindowController
    let model: SettingsModel
    private(set) var window: NSWindow?
    private var tabs: NSTabViewController?
    private var shownLanguage = ""

    init(daemon: DaemonController, windowController: WebWindowController) {
        self.daemon = daemon
        self.windowController = windowController
        model = SettingsModel(daemon: daemon)
        super.init()
        daemon.stateChanges.add { [weak self] in self?.showState() }
    }

    func show() {
        NSApp.setActivationPolicy(.regular)
        if window == nil { makeWindow() }
        Task { await model.readStatistics() }
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    /// Creates the window without showing it yet.
    func makeWindow() {
        let tabs = NSTabViewController()
        tabs.tabStyle = .toolbar
        for pane in SettingsPane.allCases {
            let page = NSHostingController(rootView: SettingsPaneView(pane: pane, model: model) { [weak self] in
                self?.windowController.send(NativeMenuAction(.checkForUpdates))
            })
            page.sizingOptions = .preferredContentSize
            let item = NSTabViewItem(viewController: page)
            item.identifier = pane.rawValue
            item.image = NSImage(systemSymbolName: pane.symbol, accessibilityDescription: nil)
            tabs.addTabViewItem(item)
        }
        let window = NSWindow(contentViewController: tabs)
        window.identifier = .settings
        window.styleMask = [.titled, .closable, .miniaturizable]
        window.toolbarStyle = .preference
        window.isReleasedWhenClosed = false
        window.delegate = self
        self.tabs = tabs
        self.window = window
        showState()
        window.center()
        window.setFrameAutosaveName("VersoSettingsFrame")
    }

    /// The person can come back from System Settings with another answer.
    func windowDidBecomeKey(_ notification: Notification) {
        model.readAccess()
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
    case permissions
    case protection
    case updates

    var symbol: String {
        switch self {
        case .general: "gearshape"
        case .photos: "sparkles"
        case .permissions: "hand.raised"
        case .protection: "lock.shield"
        case .updates: "arrow.down.circle"
        }
    }

    func title(_ text: AppText) -> String {
        switch self {
        case .general: text.general
        case .photos: text.analysis
        case .permissions: text.permissions
        case .protection: text.protection
        case .updates: text.updates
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
    var access: [PrivacyAccess: PrivacyAccess.Status] = [:]
    private(set) var waitingAccess: Set<PrivacyAccess> = []
    var problem: String?

    @ObservationIgnored private let daemon: DaemonController

    init(daemon: DaemonController) {
        self.daemon = daemon
        state = daemon.folders.state
        readAccess()
    }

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
    }

    func readStatistics() async {
        await work { try await $0.photoIndex.stats() }
    }

    func clearAnalysis() async {
        await work { try await $0.photoIndex.clear() }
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
