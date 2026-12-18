import AppKit
import Foundation

@MainActor
final class MenuBarController: NSObject {
    private unowned let daemon: DaemonController
    private unowned let windowController: WebWindowController
    private var statusItem: NSStatusItem?
    private var observerToken: UUID?

    init(daemon: DaemonController, windowController: WebWindowController) {
        self.daemon = daemon
        self.windowController = windowController
        super.init()

        syncStatusItemVisibility()

        observerToken = daemon.addStateChangeObserver { [weak self] in
            self?.syncStatusItemVisibility()
            self?.updateStatusAppearance()
            self?.rebuildMenu()
        }
    }

    private func syncStatusItemVisibility() {
        if daemon.showMenuBarExtra {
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
        button.image = makeMenuBarIcon(isPaused: daemon.isGloballyPaused)
        button.imagePosition = .imageLeading
        button.toolTip = "Verso"
    }

    private func updateStatusAppearance() {
        statusItem?.button?.image = makeMenuBarIcon(isPaused: daemon.isGloballyPaused)
    }

    private func rebuildMenu() {
        guard let statusItem else { return }
        statusItem.menu = buildStatusOrDockMenu(includeQuit: true)
    }

    func buildStatusOrDockMenu(includeQuit: Bool) -> NSMenu {
        let isEN = daemon.uiLanguage == "en"
        let menu = NSMenu()

        let statusTitle: String
        if daemon.isGloballyPaused {
            statusTitle = isEN ? "Verso: Paused" : "Verso : En pause"
        } else {
            let activeCount = daemon.rules.filter(\.isEnabled).count
            statusTitle = isEN
                ? "Verso: Watching (\(activeCount))"
                : "Verso : FSEvents actif (\(activeCount))"
        }

        let headerItem = NSMenuItem(title: statusTitle, action: nil, keyEquivalent: "")
        headerItem.isEnabled = false
        menu.addItem(headerItem)
        menu.addItem(.separator())

        let openTitle = isEN ? "Open Verso Window" : "Ouvrir la fenêtre Verso"
        let openItem = NSMenuItem(title: openTitle, action: #selector(handleOpenWindow), keyEquivalent: "")
        openItem.target = self
        menu.addItem(openItem)

        let addTitle = isEN ? "Add Watched Folder…" : "Ajouter un dossier…"
        let addItem = NSMenuItem(title: addTitle, action: #selector(handleAddFolder), keyEquivalent: "")
        addItem.target = self
        menu.addItem(addItem)

        let pauseTitle: String
        if daemon.isGloballyPaused {
            pauseTitle = isEN ? "Resume Watching" : "Reprendre la surveillance"
        } else {
            pauseTitle = isEN ? "Pause All Watching" : "Tout mettre en pause"
        }
        let pauseItem = NSMenuItem(title: pauseTitle, action: #selector(handleTogglePause), keyEquivalent: "")
        pauseItem.target = self
        menu.addItem(pauseItem)

        if !daemon.rules.isEmpty {
            menu.addItem(.separator())
            for rule in daemon.rules.prefix(8) {
                let prefixNote = rule.targetMode == .directFolder
                    ? " [\(rule.effectiveDirectPrefix)]"
                    : ""
                let stateDot = rule.isEnabled ? "● " : "❚❚ "
                let item = NSMenuItem(
                    title: "\(stateDot)\(rule.folderName)\(prefixNote)",
                    action: #selector(handleRevealRuleFolder(_:)),
                    keyEquivalent: ""
                )
                item.representedObject = rule.folderPath
                item.target = self
                menu.addItem(item)
            }
        }

        if includeQuit {
            menu.addItem(.separator())
            let quitTitle = isEN ? "Quit Verso" : "Quitter Verso"
            let quitItem = NSMenuItem(title: quitTitle, action: #selector(handleQuit), keyEquivalent: "q")
            quitItem.target = self
            menu.addItem(quitItem)
        }

        return menu
    }

    @objc private func handleOpenWindow() {
        windowController.showWindow()
    }

    @objc private func handleAddFolder() {
        Task { @MainActor [weak self] in
            guard let self else { return }
            _ = await self.daemon.pickAndAddFolder(defaultMode: .subfolders)
            self.windowController.showWindow()
        }
    }

    @objc private func handleTogglePause() {
        Task { @MainActor [weak self] in
            guard let self else { return }
            _ = await self.daemon.setGlobalPause(!self.daemon.isGloballyPaused)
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

    private func makeMenuBarIcon(isPaused: Bool) -> NSImage {
        let size = NSSize(width: 18, height: 18)
        let image = NSImage(size: size, flipped: false) { rect in
            let frameRect = rect.insetBy(dx: 2.5, dy: 2.5)
            let path = NSBezierPath(roundedRect: frameRect, xRadius: 3, yRadius: 3)
            path.lineWidth = 1.5
            NSColor.labelColor.withAlphaComponent(isPaused ? 0.45 : 1.0).setStroke()
            path.stroke()

            if isPaused {
                let leftBar = NSBezierPath(rect: NSRect(x: 7.0, y: 6.2, width: 1.5, height: 5.6))
                let rightBar = NSBezierPath(rect: NSRect(x: 9.7, y: 6.2, width: 1.5, height: 5.6))
                NSColor.labelColor.withAlphaComponent(0.55).setFill()
                leftBar.fill()
                rightBar.fill()
            } else {
                let fold = NSBezierPath()
                fold.move(to: NSPoint(x: frameRect.maxX - 4.2, y: frameRect.maxY))
                fold.line(to: NSPoint(x: frameRect.maxX, y: frameRect.maxY - 4.2))
                fold.line(to: NSPoint(x: frameRect.maxX - 4.2, y: frameRect.maxY - 4.2))
                fold.close()
                NSColor.labelColor.setFill()
                fold.fill()

                let line1 = NSBezierPath(roundedRect: NSRect(x: 5.2, y: 8.4, width: 5.2, height: 1.4), xRadius: 0.7, yRadius: 0.7)
                let line2 = NSBezierPath(roundedRect: NSRect(x: 5.2, y: 5.6, width: 7.6, height: 1.4), xRadius: 0.7, yRadius: 0.7)
                line1.fill()
                line2.fill()
            }
            return true
        }
        image.isTemplate = true
        return image
    }
}
