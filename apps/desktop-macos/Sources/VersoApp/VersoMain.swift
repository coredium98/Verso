import AppKit
import Foundation
import VersoSystem

@MainActor
final class VersoAppDelegate: NSObject, NSApplicationDelegate {
    private var daemon: DaemonController!
    private var state: WatchedFolders.State { daemon.folders.state }
    private var windowController: MainWindowController!
    private var menuBarController: MenuBarController!
    private var mainMenu: MainMenu!

    func applicationDidFinishLaunching(_ notification: Notification) {
        Self.removeOldMetadataCache()
        MacLanguage.forgetOldChoice()
        daemon = DaemonController()
        windowController = MainWindowController(daemon: daemon)
        menuBarController = MenuBarController(daemon: daemon, windowController: windowController)

        let settings = SettingsWindowController(daemon: daemon, windowController: windowController)
        windowController.backUp = { settings.backUp() }
        windowController.introducesItself = true
        mainMenu = MainMenu(daemon: daemon, windowController: windowController, settings: settings)
        showState()
        daemon.stateChanges.add { [weak self] in self?.showState() }
        NotificationCenter.default.addObserver(
            self, selector: #selector(showLogo), name: NSColor.systemColorsDidChangeNotification, object: nil
        )
        daemon.automaticBackup.start()

        let launchedSilently = CommandLine.arguments.contains("--background") || Self.isLoginItem
        if !launchedSilently {
            windowController.showWindow()
        } else if state.showMenuBarExtra {
            NSApp.setActivationPolicy(.accessory)
        } else {
            windowController.showWindow()
        }
        Task { [weak self] in
            while let self {
                lookForUpdate()
                try? await Task.sleep(for: UpdateCheck.pause)
            }
        }
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        if windowController != nil { lookForUpdate() }
    }

    /// Not from the window itself: the tests open it too, and they never use the network.
    private func lookForUpdate() {
        if state.preferences.checksForUpdates { windowController.lookForUpdate() }
    }

    /// Follows the language and the colour that the person chose.
    private func showState() {
        mainMenu.update()
        state.preferences.accentColor.apply()
        showLogo()
    }

    /// Also when the person changes the colour of the Mac.
    @objc private func showLogo() {
        state.preferences.accentColor.showLogo()
    }

    /// macOS says in its first event when it opened the app at login, without anyone asking for it.
    private static var isLoginItem: Bool {
        guard let event = NSAppleEventManager.shared().currentAppleEvent, event.eventID == kAEOpenApplication
        else { return false }
        return event.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
            || event.paramDescriptor(forKeyword: keyAELaunchedAsLogInItem) != nil
    }

    /// Earlier versions kept the metadata of the photos in this file. It is now in the photo index.
    private static func removeOldMetadataCache() {
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
        guard let file = caches?.appendingPathComponent(
            "io.github.coredium98.Verso/metadata-cache-v1.json"
        ) else { return }
        try? FileManager.default.removeItem(at: file)
    }

    /// A change that is being written in the photos ends first.
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        Task {
            await windowController.finishSaving()
            await daemon.finishChanges()
            sender.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }

    func applicationWillTerminate(_ notification: Notification) {
        daemon.shutdown()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            windowController.showWindow()
        }
        return true
    }

    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        menuBarController.buildStatusOrDockMenu(includeQuit: false)
    }
}

@main
enum VersoEntrypoint {
    private static let bundleIdentifier = "io.github.coredium98.Verso"

    static func main() {
        let currentPID = ProcessInfo.processInfo.processIdentifier
        let existingInstances = NSRunningApplication.runningApplications(withBundleIdentifier: bundleIdentifier)
            .filter { $0.processIdentifier != currentPID }

        if let activeInstance = existingInstances.first {
            activeInstance.activate()
            exit(0)
        }

        let app = NSApplication.shared
        let delegate = MainActor.assumeIsolated {
            VersoAppDelegate()
        }
        app.delegate = delegate
        app.run()
    }
}
