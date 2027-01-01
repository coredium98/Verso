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
    let controller: WebWindowController

    var browser: PhotoBrowser { controller.browser }
    var inspector: PhotoInspector { controller.inspector }
    var names: [String] { browser.shownPaths.map { ($0 as NSString).lastPathComponent } }
    /// As Verso writes it: macOS has two names for its temporary folder.
    func path(_ name: String) -> String {
        browser.shownPaths.first { $0.hasSuffix("/Archive/" + name) } ?? folder.path + "/" + name
    }
}

/// `withPage` also runs the web interface, which still shows the dialogs.
@MainActor
func withArchive(
    _ files: [String], picture: CGImage = TestPicture.grid(cell: 16), withPage: Bool = false,
    _ body: (Archive) async throws -> Void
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
    let controller = WebWindowController(daemon: daemon)
    withPage ? controller.makeWindow() : controller.makeWindowWithoutPage()
    defer { controller.window?.close() }
    controller.window?.orderBack(nil)
    if withPage {
        try await showPhotos(of: controller)
    } else {
        controller.apply(try update("""
        { "activeTab": "studio", "selectedFolderID": "\(id)", "folders": [{
          "id": "\(id)", "ruleID": "\(id)", "relativePath": null, "name": "Archive", "detail": "",
          "isPaused": false, "actions": [], "children": [{
            "id": "\(id)/B", "ruleID": "\(id)", "relativePath": "B", "name": "B", "detail": "",
            "isPaused": false, "actions": [], "children": []
          }]
        }] }
        """))
    }
    controller.browser.sort(by: .name, isDescending: false)
    controller.browser.show(as: .grid)
    try await until { controller.browser.shownPaths.count == files.count }
    let root = try #require(daemon.folders.folder(id)?.path)
    try await body(Archive(
        folder: URL(fileURLWithPath: root), support: support, ruleID: id, daemon: daemon, controller: controller
    ))
}

@MainActor
func showPhotos(of controller: WebWindowController) async throws {
    try await until { controller.model.selectedFolderID != nil }
    controller.send(NativeMenuAction(.selectTab, value: "studio"))
    try await until { controller.model.showsPhotos }
}

@MainActor
func update(_ json: String) throws -> WindowUpdate {
    try JSONDecoder().decode(WindowUpdate.self, from: Data(json.utf8))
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

@MainActor
func press(_ key: String, in view: NSView) throws {
    let event = try #require(NSEvent.keyEvent(
        with: .keyDown, location: .zero, modifierFlags: [], timestamp: 0,
        windowNumber: view.window?.windowNumber ?? 0, context: nil,
        characters: key, charactersIgnoringModifiers: key, isARepeat: false, keyCode: 0
    ))
    view.keyDown(with: event)
}
