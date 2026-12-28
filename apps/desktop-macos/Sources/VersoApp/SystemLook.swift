import AppKit
import VersoSystem

/// Gives the page the accent colour and the accessibility settings that WebKit does not tell it.
@MainActor
enum SystemLook {
    /// A script that can run again after each change.
    static var script: String {
        let reducesTransparency = NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency
        return """
        (() => {
          const root = document.documentElement;
          root.style.setProperty("--system-accent-light", "\(accent(.aqua))");
          root.style.setProperty("--system-accent-dark", "\(accent(.darkAqua))");
          root.toggleAttribute("data-reduce-transparency", \(reducesTransparency));
        })();
        """
    }

    /// Calls `change` when the person changes one of these settings.
    static func observe(_ change: @escaping @MainActor () -> Void) -> [any NSObjectProtocol] {
        [
            NotificationCenter.default.addObserver(
                forName: NSColor.systemColorsDidChangeNotification, object: nil, queue: .main
            ) { _ in MainActor.assumeIsolated(change) },
            NSWorkspace.shared.notificationCenter.addObserver(
                forName: NSWorkspace.accessibilityDisplayOptionsDidChangeNotification, object: nil, queue: .main
            ) { _ in MainActor.assumeIsolated(change) },
        ]
    }

    static func stopObserving(_ tokens: [any NSObjectProtocol]) {
        for token in tokens {
            NotificationCenter.default.removeObserver(token)
            NSWorkspace.shared.notificationCenter.removeObserver(token)
        }
    }

    private static func accent(_ name: NSAppearance.Name) -> String {
        var color: NSColor?
        NSAppearance(named: name)?.performAsCurrentDrawingAppearance {
            color = NSColor.controlAccentColor.usingColorSpace(.sRGB)
        }
        guard let color else { return "#007aff" }
        let parts = [color.redComponent, color.greenComponent, color.blueComponent]
        return "#" + parts.map { String(format: "%02x", Int(($0 * 255).rounded())) }.joined()
    }
}

extension WatchedFolders.Appearance {
    /// What macOS gives to every window, the web views included. `nil` follows the system.
    var forWindows: NSAppearance? {
        switch self {
        case .system: nil
        case .light: NSAppearance(named: .aqua)
        case .dark: NSAppearance(named: .darkAqua)
        }
    }
}
