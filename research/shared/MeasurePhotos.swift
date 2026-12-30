import AppKit
import Testing
import WebKit
@testable import VersoApp
@testable import VersoMetadata

/// Analyzes clones of the photos in a separate index. The originals are only read.
@MainActor
struct MeasurePhotos {
    @Test(.enabled(if: ProcessInfo.processInfo.environment["VERSO_PHOTOS"] != nil), .timeLimit(.minutes(30)))
    func analyze() async throws {
        let environment = ProcessInfo.processInfo.environment
        let source = URL(fileURLWithPath: environment["VERSO_PHOTOS"]!).resolvingSymlinksInPath()
        let work = URL(fileURLWithPath: environment["VERSO_TRIAL"]!).resolvingSymlinksInPath()
        let album = work.appendingPathComponent("Album/Photos")
        let files = FileManager.default
        try files.createDirectory(at: album, withIntermediateDirectories: true)
        let kinds: Set = ["jpg", "jpeg", "heic", "png", "tif", "tiff"]
        var count = 0
        let found = (files.enumerator(at: source, includingPropertiesForKeys: nil)?.allObjects ?? []).compactMap { $0 as? URL }
        for file in found.sorted(by: { $0.path.localizedStandardCompare($1.path) == .orderedAscending }) where kinds.contains(file.pathExtension.lowercased()) {
            // The number keeps two photos of different folders apart. copyItem makes a clone.
            count += 1
            try files.copyItem(at: file, to: album.appendingPathComponent(String(format: "%05d.", count) + file.pathExtension.lowercased()))
            // The order of the names is the order of the source, like a roll that was scanned.
        }
        print("COPIED", count)
        let daemon = DaemonController(directory: work.appendingPathComponent("Support"))
        defer { daemon.shutdown() }
        await daemon.folders.change("setGlobalPause", ["paused": true])
        _ = await daemon.folders.add([work.appendingPathComponent("Album")], targetMode: .subfolders)
        let controller = WebWindowController(daemon: daemon)
        controller.makeWindow()
        let page = try #require(controller.webView)
        defer { controller.window?.close() }
        for _ in 0..<100 {
            if let ready = try? await page.callAsyncJavaScript("return document.body.innerText.length > 100", contentWorld: .page) as? Bool, ready { break }
            try await Task.sleep(for: .milliseconds(100))
        }
        let clock = ContinuousClock(), start = clock.now
        let answer = try await page.callAsyncJavaScript("""
            const send = async (command, payload) => JSON.parse(await webkit.messageHandlers.verso.postMessage({ command, payload }));
            const ruleID = (await send('getSnapshot')).data.rules[0].id;
            const media = await send('listFolderMedia', { ruleID, includeMetadata: true });
            const scans = await send('analyzeFolderScans', { ruleID, forceIndex: true });
            return 'media ' + media.data.length + ' scans ' + scans.ok;
            """, contentWorld: .page)
        print("ANALYZED", answer ?? "", clock.now - start)
    }
}
