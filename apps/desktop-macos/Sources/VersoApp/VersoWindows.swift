import AppKit
import VersoSystem

extension NSUserInterfaceItemIdentifier {
    /// The window of the interface.
    static let main = NSUserInterfaceItemIdentifier("main")
    static let settings = NSUserInterfaceItemIdentifier("settings")
    static let help = NSUserInterfaceItemIdentifier("help")
    static let update = NSUserInterfaceItemIdentifier("update")
}

extension NSWindow {
    var isVersoWindow: Bool { [.main, .settings, .help, .update].contains(identifier) }

    /// The window that can receive a new sheet: a sheet that is already open, or the window itself.
    var frontmostSheet: NSWindow {
        attachedSheet?.frontmostSheet ?? self
    }
}

extension NSOpenPanel {
    /// Chooses folders instead of files.
    static func forFolders(prompt: String) -> NSOpenPanel {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false
        panel.prompt = prompt
        return panel
    }
}

extension NSSavePanel {
    /// Asks the person, in a sheet of the window they are using. Answers `false` when they cancel.
    func ask() async -> Bool {
        NSApp.activate(ignoringOtherApps: true)
        let windows = NSApp.windows.filter { $0.isVersoWindow && $0.isVisible && !$0.isMiniaturized }
        let window = windows.first(where: \.isKeyWindow) ?? windows.first { $0.identifier == .main }
        guard let window else {
            return await begin() == .OK
        }
        return await beginSheetModal(for: window.frontmostSheet) == .OK
    }
}

extension URL {
    var isFolder: Bool { (try? resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true }
}
