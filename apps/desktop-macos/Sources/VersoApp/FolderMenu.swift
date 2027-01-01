import AppKit

/// The actions of the selected folder or album, in the toolbar and in the menu bar.
@MainActor
final class FolderMenu: NSObject, NSMenuDelegate, NSMenuItemValidation {
    private unowned let windowController: MainWindowController

    init(windowController: MainWindowController) {
        self.windowController = windowController
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        guard let open = windowController.model.openItem else {
            let item = NSMenuItem(title: windowController.model.text.noFolder, action: nil, keyEquivalent: "")
            item.isEnabled = false
            menu.addItem(item)
            return
        }
        if windowController.canMakeBook {
            let item = NSMenuItem(title: windowController.model.text.makeBook, action: #selector(makeBook), keyEquivalent: "")
            item.target = self
            menu.addItem(item)
            menu.addItem(.separator())
        }
        for action in open.actions {
            if action.isDestructive { menu.addItem(.separator()) }
            let item = NSMenuItem(title: windowController.model.text.title(of: action, for: open), action: #selector(run), keyEquivalent: "")
            switch action {
            case .scan: item.keyEquivalent = "r"
            case .reveal: item.keyEquivalent = "R"
            default: break
            }
            item.target = self
            item.representedObject = action
            menu.addItem(item)
        }
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool { windowController.takesCommands }

    @objc private func makeBook() { windowController.makeBook() }

    @objc private func run(_ sender: NSMenuItem) {
        guard let action = sender.representedObject as? FolderAction,
              let open = windowController.model.openItem else { return }
        windowController.run(action, on: open)
    }
}
