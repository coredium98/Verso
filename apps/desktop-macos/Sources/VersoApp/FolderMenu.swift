import AppKit

/// The actions of the selected folder, in the toolbar and in the menu bar.
@MainActor
final class FolderMenu: NSObject, NSMenuDelegate {
    private unowned let windowController: WebWindowController

    init(windowController: WebWindowController) {
        self.windowController = windowController
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        guard let rule = windowController.model.selectedRule else {
            let item = NSMenuItem(title: windowController.model.text.noFolder, action: nil, keyEquivalent: "")
            item.isEnabled = false
            menu.addItem(item)
            return
        }
        for action in rule.actions {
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

    @objc private func run(_ sender: NSMenuItem) {
        guard let action = sender.representedObject as? String,
              let rule = windowController.model.selectedRule else { return }
        windowController.send(NativeMenuAction(.folderAction, ruleID: rule.ruleID, value: action))
    }
}
