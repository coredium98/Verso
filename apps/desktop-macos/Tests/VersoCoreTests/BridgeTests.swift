import Foundation
import Testing
import WebKit
@testable import VersoApp
@testable import VersoMetadata
@testable import VersoSystem

@Suite("Commands of the interface, sent from a real web page")
@MainActor
struct BridgeTests {
    private func inTemporaryFolder(_ body: (URL) async throws -> Void) async throws {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoBridge-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        try await body(folder)
    }

    /// Sends a command the way the interface does, and reads its answer.
    private func send(_ command: String, _ payload: [String: Any], from page: WKWebView) async throws -> [String: Any] {
        let reply = try await page.callAsyncJavaScript(
            "return await webkit.messageHandlers.verso.postMessage({ command, payload });",
            arguments: ["command": command, "payload": payload],
            contentWorld: .page
        )
        let text = try #require(reply as? String)
        return try #require(try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any])
    }

    @Test("Changes settings, numbers photos, undoes, and respects the protection of originals")
    func answersTheInterface() async throws {
        try await inTemporaryFolder { base in
            let album = base.appendingPathComponent("Été", isDirectory: true)
            try FileManager.default.createDirectory(at: album, withIntermediateDirectories: true)
            try Data("photo".utf8).write(to: album.appendingPathComponent("SCAN.JPG"))
            func names() throws -> [String] { try FileManager.default.contentsOfDirectory(atPath: album.path) }

            let daemon = DaemonController(directory: base)
            defer { daemon.shutdown() }
            let window = WebWindowController(daemon: daemon)
            let router = BridgeRouter(daemon: daemon, windowController: window)
            let configuration = WKWebViewConfiguration()
            configuration.userContentController.addScriptMessageHandler(router, contentWorld: .page, name: "verso")
            let page = WKWebView(frame: .zero, configuration: configuration)
            let id = try #require(await daemon.folders.add([album], targetMode: .directFolder))

            @MainActor func data(_ command: String, _ payload: [String: Any] = [:]) async throws -> [String: Any] {
                let answer = try await send(command, payload, from: page)
                #expect(answer["ok"] as? Bool == true, "\(command): \(answer)")
                return try #require(answer["data"] as? [String: Any])
            }

            let change: [String: Any] = ["ruleID": id, "zeroPadDigits": 3, "lowercaseExtension": true, "separator": "_"]
            let rules = try await data("updateRule", change)["rules"] as? [[String: Any]]
            #expect(rules?.first?["zeroPadDigits"] as? Int == 3)
            #expect(rules?.first?["lowercaseExtension"] as? Bool == true)

            let folder: [String: Any] = ["ruleID": id, "relativeSubfolderPath": NSNull()]
            #expect(try await data("previewNumberExisting", folder)["totalFiles"] as? Int == 1)
            _ = try await data("executeNumberExisting", folder)
            #expect(try names().map(\.precomposedStringWithCanonicalMapping) == ["Été_001.jpg"])
            #expect(daemon.hasUndoableActivity)

            let undone = try await data("undoLatestAction")
            #expect(undone["kind"] as? String == "rename")
            #expect((undone["snapshot"] as? [String: Any])?["recentActivity"] as? [String] == [])
            #expect(try names() == ["SCAN.JPG"])

            #expect(try await data("setMasterFilesLocked", ["locked": true])["masterFilesLocked"] as? Bool == true)
            #expect(try await data("executeNumberExisting", folder)["lastError"] is String)
            #expect(try names() == ["SCAN.JPG"])
            let edit: [String: Any] = ["filePaths": [album.appendingPathComponent("SCAN.JPG").path], "patch": ["caption": "x"]]
            let refused = try await data("applyMetadataBatch", edit)
            #expect(refused["failedCount"] as? Int == 1)
            #expect(refused["firstError"] is String)

            // Too short to be sent to OpenStreetMap.
            let places = try await send("searchPlaces", ["query": " ab ", "language": "fr"], from: page)
            #expect(places["ok"] as? Bool == true)
            #expect((places["data"] as? [Any])?.isEmpty == true)

            #expect(try await send("addFolder", ["path": "/"], from: page)["ok"] as? Bool == false)

            // A forgotten or wrong value is refused, not read as an empty text.
            #expect(try await send("listFolderMedia", [:], from: page)["ok"] as? Bool == false)
            #expect(try await send("inspectMedia", ["filePath": 3], from: page)["ok"] as? Bool == false)

            // The list of the folder and its key follow a photo that is deleted.
            @MainActor func filesKey() async throws -> String? {
                (try await data("getSnapshot")["rules"] as? [[String: Any]])?.first?["filesKey"] as? String
            }
            @MainActor func listed() async throws -> [String?] {
                let answer = try await send("listFolderMedia", ["ruleID": id, "recursive": true], from: page)
                return try #require(answer["data"] as? [[String: Any]]).map { $0["filename"] as? String }
            }
            let before = try #require(await filesKey())
            #expect(try await listed() == ["SCAN.JPG"])
            try FileManager.default.removeItem(at: album.appendingPathComponent("SCAN.JPG"))
            #expect(try await filesKey() != before)
            #expect(try await listed() == [])
        }
    }
}
