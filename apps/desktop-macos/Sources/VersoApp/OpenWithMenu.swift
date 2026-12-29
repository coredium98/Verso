import AppKit

/// The apps that open the chosen photos, in the menu bar. Like in the Finder: the default app, the
/// others by name, then any other app.
@MainActor
final class OpenWithMenu: NSObject, NSMenuDelegate, NSMenuItemValidation {
    private unowned let windowController: WebWindowController

    init(windowController: WebWindowController) {
        self.windowController = windowController
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        let model = windowController.model
        let apps = canOpen ? PhotoApps.apps(for: model.selectedFormatSamples) : []
        let items = apps.map { app in
            let title = app.isDefault ? model.text.defaultApp(app.name) : app.name
            let item = item(title, app: app.id)
            item.image = PhotoApps.icon(of: app)
            Self.keepImage(of: item)
            return item
        }
        let usual = items.prefix(apps.prefix(while: \.isDefault).count)
        let others = items.dropFirst(usual.count)
        menu.removeAllItems()
        for group in [usual, others, [item(model.text.openWithOther, app: nil)]] where !group.isEmpty {
            if menu.numberOfItems > 0 { menu.addItem(.separator()) }
            group.forEach(menu.addItem)
        }
    }

    /// The submenu stays available without a photo, so that a person can see what it is for.
    func validateMenuItem(_ item: NSMenuItem) -> Bool { canOpen }

    private var canOpen: Bool {
        windowController.isWindowOpen && windowController.model.canRun(.open)
    }

    private func item(_ title: String, app: String?) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: #selector(open), keyEquivalent: "")
        item.target = self
        item.representedObject = app
        return item
    }

    /// macOS 27 hides the images of menus unless an app asks for them. Verso is built with an older SDK
    /// that does not name this setting: `NSMenuItemImageVisibilityVisible` is 1.
    private static func keepImage(of item: NSMenuItem) {
        guard item.responds(to: NSSelectorFromString("setPreferredImageVisibility:")) else { return }
        item.setValue(1, forKey: "preferredImageVisibility")
    }

    /// The interface knows every chosen photo.
    @objc private func open(_ sender: NSMenuItem) {
        windowController.send(NativeMenuAction(.openPhotosWith, value: sender.representedObject as? String))
    }
}
