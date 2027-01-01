import AppKit

/// The actions of the selected folder or album, in the toolbar and in the menu bar.
@MainActor
final class FolderMenu: NSObject, NSMenuDelegate {
    private unowned let windowController: WebWindowController

    init(windowController: WebWindowController) {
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
            if action.isDestructive == true { menu.addItem(.separator()) }
            let item = NSMenuItem(title: action.title, action: #selector(run), keyEquivalent: "")
            switch action.id {
            case "scan": item.keyEquivalent = "r"
            case "reveal": item.keyEquivalent = "R"
            default: break
            }
            item.target = self
            item.representedObject = action.id
            menu.addItem(item)
        }
    }

    @objc private func makeBook() { windowController.makeBook() }

    @objc private func run(_ sender: NSMenuItem) {
        guard let action = sender.representedObject as? String,
              let open = windowController.model.openItem else { return }
        windowController.send(NativeMenuAction(.folderAction, ruleID: open.ruleID, value: action))
    }
}
