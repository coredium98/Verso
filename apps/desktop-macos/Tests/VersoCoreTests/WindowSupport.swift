import AppKit
import Foundation
import Testing
@testable import VersoMetadata
@testable import VersoApp

/// Real photos in a real folder, in the window of the app.
@MainActor
struct Archive {
    let folder: URL
    /// Where the core keeps its files.
    let support: URL
    let ruleID: String
    let daemon: DaemonController
    let controller: MainWindowController

    var browser: PhotoBrowser { controller.browser }
    var inspector: PhotoInspector { controller.inspector }
    var names: [String] { browser.shownPaths.map { ($0 as NSString).lastPathComponent } }
    /// As Verso writes it: macOS has two names for its temporary folder.
    func path(_ name: String) -> String {
        browser.shownPaths.first { $0.hasSuffix("/Archive/" + name) } ?? folder.path + "/" + name
    }
}

@MainActor
func withArchive(
    _ files: [String], picture: CGImage = TestPicture.grid(cell: 16), _ body: (Archive) async throws -> Void
) async throws {
    let base = FileManager.default.temporaryDirectory
        .appendingPathComponent("VersoPhotos-\(UUID().uuidString)", isDirectory: true)
    let folder = base.appendingPathComponent("Archive", isDirectory: true)
    defer { try? FileManager.default.removeItem(at: base) }
    for file in files {
        let url = folder.appendingPathComponent(file)
        try FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(), withIntermediateDirectories: true
        )
        try TestPicture.write(picture, to: url)
    }
    let support = base.appendingPathComponent("Support")
    let daemon = DaemonController(directory: support)
    defer { daemon.shutdown() }
    await daemon.folders.change("setLanguage", ["language": "en"])
    // Verso would give its own names to the photos that arrive.
    await daemon.folders.change("setGlobalPause", ["paused": true])
    let id = try #require(await daemon.folders.add([folder]))
    let suite = "VersoTests-\(UUID().uuidString)"
    let settings = try #require(UserDefaults(suiteName: suite))
    defer { settings.removePersistentDomain(forName: suite) }
    let controller = MainWindowController(daemon: daemon, settings: settings)
    controller.makeWindow()
    defer { controller.window?.close() }
    controller.window?.orderBack(nil)
    try await until { controller.model.selectedFolderID == id }
    controller.selectTab(.studio)
    controller.browser.sort(by: .name, isDescending: false)
    controller.browser.show(as: .grid)
    try await until { controller.browser.shownPaths.count == files.count }
    let root = try #require(daemon.folders.folder(id)?.path)
    try await body(Archive(
        folder: URL(fileURLWithPath: root), support: support, ruleID: id, daemon: daemon, controller: controller
    ))
}

@MainActor
func until(
    _ location: SourceLocation = #_sourceLocation, _ condition: () -> Bool
) async throws {
    for _ in 0..<100 {
        if condition() { return }
        try await Task.sleep(for: .milliseconds(50))
    }
    Issue.record("It never happened", sourceLocation: location)
}

@MainActor
func find<View: NSView>(_ type: View.Type, in view: NSView?) -> View? {
    (view as? View) ?? view?.subviews.lazy.compactMap { find(type, in: $0) }.first
}

/// A hidden view can also be out of the window.
@MainActor
func isSeen(_ view: NSView) -> Bool { view.window != nil && !view.isHiddenOrHasHiddenAncestor }

@MainActor
func press(_ key: String, in view: NSView) throws {
    let event = try #require(NSEvent.keyEvent(
        with: .keyDown, location: .zero, modifierFlags: [], timestamp: 0,
        windowNumber: view.window?.windowNumber ?? 0, context: nil,
        characters: key, charactersIgnoringModifiers: key, isARepeat: false, keyCode: 0
    ))
    view.keyDown(with: event)
}
