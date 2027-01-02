import AppKit
import Foundation
import VersoSystem

@MainActor
final class MenuBarController: NSObject {
    private unowned let daemon: DaemonController
    private unowned let windowController: MainWindowController
    private var statusItem: NSStatusItem?
    private var state: WatchedFolders.State { daemon.folders.state }

    init(daemon: DaemonController, windowController: MainWindowController) {
        self.daemon = daemon
        self.windowController = windowController
        super.init()

        syncStatusItemVisibility()

        daemon.stateChanges.add { [weak self] in
            self?.syncStatusItemVisibility()
            self?.updateStatusAppearance()
            self?.rebuildMenu()
        }
        windowController.releaseNews.add { [weak self] in self?.rebuildMenu() }
    }

    private func syncStatusItemVisibility() {
        if state.showMenuBarExtra {
            if statusItem == nil {
                statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
                configureStatusButton()
                rebuildMenu()
            }
        } else if let existing = statusItem {
            NSStatusBar.system.removeStatusItem(existing)
            statusItem = nil
        }
    }

    private func configureStatusButton() {
        guard let button = statusItem?.button else { return }
        button.image = Symbol.photoStack.image("Verso")
        button.toolTip = "Verso"
        updateStatusAppearance()
    }

    private func updateStatusAppearance() {
        // macOS dims the icon of an app that is paused.
        statusItem?.button?.appearsDisabled = state.isGloballyPaused
    }

    private func rebuildMenu() {
        guard let statusItem else { return }
        statusItem.menu = buildStatusOrDockMenu(includeQuit: true)
    }

    func buildStatusOrDockMenu(includeQuit: Bool) -> NSMenu {
        let text = AppText(language: state.uiLanguage)
        let menu = NSMenu()
        let statusTitle = state.isGloballyPaused
            ? text.statusPaused
            : text.statusWatching(state.folders.count)
        let headerItem = NSMenuItem(title: statusTitle, action: nil, keyEquivalent: "")
        headerItem.isEnabled = false
        menu.addItem(headerItem)
        menu.addItem(.separator())

        if let release = windowController.model.newRelease {
            let updateItem = NSMenuItem(
                title: text.updateTo(release.version), action: #selector(handleShowUpdate), keyEquivalent: ""
            )
            updateItem.target = self
            menu.addItem(updateItem)
            menu.addItem(.separator())
        }

        let openItem = NSMenuItem(title: text.openWindow, action: #selector(handleOpenWindow), keyEquivalent: "")
        openItem.target = self
        menu.addItem(openItem)

        let addItem = NSMenuItem(title: text.addFolder, action: #selector(handleAddFolder), keyEquivalent: "")
        addItem.target = self
        menu.addItem(addItem)

        let pauseTitle = state.isGloballyPaused ? text.resumeWatching : text.pauseWatching
        let pauseItem = NSMenuItem(title: pauseTitle, action: #selector(handleTogglePause), keyEquivalent: "")
        pauseItem.target = self
        menu.addItem(pauseItem)

        if !state.folders.isEmpty {
            menu.addItem(.separator())
            for rule in state.folders.prefix(8) {
                let item = NSMenuItem(
                    title: rule.name,
                    action: #selector(handleRevealRuleFolder(_:)),
                    keyEquivalent: ""
                )
                item.representedObject = rule.path
                item.target = self
                menu.addItem(item)
            }
        }

        if includeQuit {
            menu.addItem(.separator())
            let quitItem = NSMenuItem(title: text.quit, action: #selector(handleQuit), keyEquivalent: "q")
            quitItem.target = self
            menu.addItem(quitItem)
        }

        return menu
    }

    @objc private func handleOpenWindow() {
        windowController.showWindow()
    }

    @objc private func handleShowUpdate() {
        windowController.showUpdate()
    }

    @objc private func handleAddFolder() {
        windowController.addFolder()
    }

    @objc private func handleTogglePause() {
        Task { @MainActor [weak self] in
            await self?.daemon.togglePause()
        }
    }

    @objc private func handleRevealRuleFolder(_ sender: NSMenuItem) {
        if let path = sender.representedObject as? String {
            daemon.revealInFinder(path: path)
        }
    }

    @objc private func handleQuit() {
        NSApp.terminate(nil)
    }
}
