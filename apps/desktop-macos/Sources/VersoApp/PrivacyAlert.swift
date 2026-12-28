import AppKit
import VersoMetadata

/// Says which access is missing, and opens the right page of System Settings.
@MainActor
enum PrivacyAlert {
    private static var isShown = false

    static func show(_ access: PrivacyAccess, text: AppText, on window: NSWindow?) {
        guard let window, !isShown else { return }
        isShown = true
        make(access, text: text).beginSheetModal(for: window.frontmostSheet) { answer in
            isShown = false
            if answer == .alertFirstButtonReturn { openSettings(for: access) }
        }
    }

    static func make(_ access: PrivacyAccess, text: AppText) -> NSAlert {
        let alert = NSAlert()
        alert.messageText = text.accessMissing(access)
        alert.informativeText = text.accessAdvice
        alert.addButton(withTitle: text.openSystemSettings)
        alert.addButton(withTitle: text.notNow)
        // Escape closes the alert, whatever the language of its button.
        alert.buttons.last?.keyEquivalent = "\u{1b}"
        return alert
    }

    static func openSettings(for access: PrivacyAccess) {
        guard let page = access.settingsPage else { return }
        NSWorkspace.shared.open(page)
    }
}
