import AppKit
import Foundation

@MainActor
final class VersoAppDelegate: NSObject, NSApplicationDelegate {
    private var daemon: DaemonController!
    private var windowController: WebWindowController!
    private var menuBarController: MenuBarController!

    func applicationDidFinishLaunching(_ notification: Notification) {
        installStandardEditMenu()

        daemon = DaemonController()
        windowController = WebWindowController(daemon: daemon)
        menuBarController = MenuBarController(daemon: daemon, windowController: windowController)

        let launchedSilently = CommandLine.arguments.contains("--background")
        if !launchedSilently {
            windowController.showWindow()
        } else {
            NSApp.setActivationPolicy(.accessory)
        }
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

    /// Installs standard macOS Edit / Window menus so Cmd+C, Cmd+V, Cmd+A, Cmd+Z, and Cmd+W work inside WKWebView inputs.
    private func installStandardEditMenu() {
        let mainMenu = NSMenu()

        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Verso", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu

        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu

        NSApp.mainMenu = mainMenu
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
