import AppKit
import Foundation
import VersoMetadata
import VersoSystem
import WebKit

@MainActor
final class BridgeRouter: NSObject, WKScriptMessageHandlerWithReply {
    private unowned let daemon: DaemonController
    private var folders: WatchedFolders { daemon.folders }
    private weak var windowController: WebWindowController?

    init(daemon: DaemonController, windowController: WebWindowController) {
        self.daemon = daemon
        self.windowController = windowController
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void
    ) {
        guard let body = message.body as? [String: Any],
              let command = body["command"] as? String else {
            replyHandler(encodeError("Malformed IPC request"), nil)
            return
        }

        let payloadDict = (body["payload"] as? [String: Any]) ?? [:]

        // Synchronous @MainActor fast path for window drag/zoom gestures so AppKit receives the active mouseDown immediately.
        if command == "beginWindowDrag" {
            windowController?.beginWindowDrag()
            replyHandler((try? encodeSuccess(["ok": true])) ?? "{\"ok\":true,\"data\":{\"ok\":true}}", nil)
            return
        }
        if command == "zoomWindow" {
            windowController?.zoomOrMinimizeWindowFromTitlebar()
            replyHandler((try? encodeSuccess(["ok": true])) ?? "{\"ok\":true,\"data\":{\"ok\":true}}", nil)
            return
        }

        Task { @MainActor in
            do {
                let jsonString = try await dispatch(command: command, payload: payloadDict)
                replyHandler(jsonString, nil)
            } catch {
                replyHandler(encodeError(error.localizedDescription), nil)
            }
        }
    }

    private func dispatch(command: String, payload: [String: Any]) async throws -> String {
        switch command {
        case "getSnapshot":
            windowController?.markFrontendReady()
            return encodeSuccess(try await folders.snapshot())

        // The core answers these without changing anything.
        case "previewWhitespaceCleanup", "previewSeriesAction", "previewCapitalizeFolders",
             "previewNumberExisting", "previewRootInbox", "getMasterFilesLocked":
            return encodeSuccess(try await folders.forward(command, payload: json(payload)))

        // The answer is the new state of the app, which the interface then shows.
        case "dismissError", "updateRule", "removeRule", "setSubfolderOverride", "removeSubfolderOverride",
             "scanRuleNow", "createSubfolder", "applyRootInboxRouting",
             "executeWhitespaceCleanup", "executeSeriesAction", "executeCapitalizeFolders",
             "executeNumberExisting", "undoRename", "undoLatestBatch", "clearActivity",
             "setGlobalPause", "setShowMenuBarExtra", "setLanguage":
            return encodeSuccess(try await folders.forwardChange(command, payload: json(payload)))

        // The answer only holds a part of what changed.
        case "setMasterFilesLocked", "addIgnoredRootPrefix", "removeIgnoredRootPrefix":
            let answer = try await folders.forwardChange(command, payload: json(payload))
            folders.pushSnapshot()
            return encodeSuccess(answer)

        case "setLaunchAtLogin":
            await folders.setLaunchAtLogin((payload["enabled"] as? Bool) ?? false)
            return encodeSuccess(try await folders.snapshot())

        case "pickAndAddFolder":
            let mode = (payload["targetMode"] as? String).flatMap(WatchedFolders.TargetMode.init(rawValue:))
            await daemon.pickAndAddFolder(targetMode: mode ?? .subfolders)
            return encodeSuccess(try await folders.snapshot())

        case "reauthorizeFolder":
            await daemon.reauthorizeFolder((payload["ruleID"] as? String) ?? "")
            return encodeSuccess(try await folders.snapshot())

        case "openPrivacySettings":
            daemon.openFullDiskAccessSettings()
            return try encodeSuccess(["ok": true])

        case "undoLatestAction":
            switch try await daemon.undoLatestAction() {
            case .none:
                return try encodeSuccess(["kind": "none"])
            case let .rename(snapshot):
                return encodeSuccess(CoreJSON(text: #"{"kind":"rename","snapshot":\#(snapshot.text)}"#))
            case let .metadata(result):
                return try encodeSuccess(UndoneMetadata(metadata: result))
            }

        case "inspectMedia":
            let path = (payload["filePath"] as? String) ?? ""
            return try encodeSuccess(await daemon.inspectMedia(filePath: path))

        case "listFolderMedia":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let rel = payload["relativeSubfolderPath"] as? String
            let recursive = (payload["recursive"] as? Bool) ?? (rel == nil || rel?.isEmpty == true)
            let fastOnly = (payload["fastOnly"] as? Bool) ?? false
            return try encodeSuccess(
                await daemon.listFolderMedia(
                    ruleID: ruleID,
                    relativeSubfolderPath: rel,
                    recursive: recursive,
                    fastOnly: fastOnly
                )
            )

        case "applyMetadataBatch":
            let dto = try decodePayload(ApplyMetadataBatchPayloadDTO.self, from: payload)
            return try encodeSuccess(await daemon.applyMetadataBatch(dto))

        case "undoMetadataBatch":
            return try encodeSuccess(await daemon.undoMetadataBatch())

        case "quickLookMedia":
            let path = (payload["filePath"] as? String) ?? ""
            QuickLookController.shared.togglePreview(forFilePath: path)
            return try encodeSuccess(["ok": true])

        case "revealInFinder":
            let path = (payload["path"] as? String) ?? ""
            daemon.revealInFinder(path: path)
            return try encodeSuccess(["ok": true])

        case "copyToClipboard":
            let text = (payload["text"] as? String) ?? ""
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(text, forType: .string)
            return try encodeSuccess(["ok": true])

        case "setWindowTitle":
            let title = (payload["title"] as? String) ?? ""
            windowController?.updateWindowTitle(title)
            return try encodeSuccess(["ok": true])

        case "beginWindowDrag":
            windowController?.beginWindowDrag()
            return try encodeSuccess(["ok": true])

        case "zoomWindow":
            windowController?.zoomOrMinimizeWindowFromTitlebar()
            return try encodeSuccess(["ok": true])

        case "searchPlaces":
            let query = (payload["query"] as? String) ?? ""
            let language = (payload["language"] as? String) ?? "fr"
            return try encodeSuccess(await daemon.searchPlaces(query: query, language: language))

        case "detectFaces":
            let filePath = (payload["filePath"] as? String) ?? ""
            return try encodeSuccess(await daemon.detectFaces(filePath: filePath))

        case "searchContacts":
            let query = (payload["query"] as? String) ?? ""
            return try encodeSuccess(await daemon.searchContacts(query: query))

        case "createContact":
            let dto = try decodePayload(CreateContactPayloadDTO.self, from: payload)
            return try encodeSuccess(await daemon.createContact(dto))

        case "approveFaceSuggestions":
            let dto = try decodePayload(ApproveFaceSuggestionsPayloadDTO.self, from: payload)
            return try encodeSuccess(await daemon.approveFaceSuggestions(dto))

        case "analyzeFolderPeople":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let rel = payload["relativeSubfolderPath"] as? String
            let forceIndex = (payload["forceIndex"] as? Bool) ?? false
            return try await encodeSuccess(
                daemon.photoIndex.analyzePeople(ruleID: ruleID, subfolder: rel, analyzeFirst: forceIndex)
            )

        case "dismissAISuggestions":
            let keys = (payload["keys"] as? [String]) ?? []
            return try await encodeSuccess(["dismissedCount": daemon.photoIndex.dismissSuggestions(keys)])

        case "getAIIndexStats":
            return try await encodeSuccess(daemon.photoIndex.stats())

        case "clearAIIndex":
            return try await encodeSuccess(daemon.photoIndex.clear())

        case "getAIIndexProgress":
            return try encodeSuccess(daemon.photoIndex.progress)

        case "setAIIndexPaused":
            let paused = (payload["paused"] as? Bool) ?? false
            return try encodeSuccess(daemon.photoIndex.setPaused(paused))

        case "splitFlatbedScan":
            let filePath = (payload["filePath"] as? String) ?? ""
            return try encodeSuccess(try await daemon.splitFlatbedScan(filePath: filePath))

        case "previewPhotoRestoration":
            let filePath = (payload["filePath"] as? String) ?? ""
            let strength = (payload["strength"] as? Double) ?? 0.75
            return try encodeSuccess(
                try await daemon.previewPhotoRestoration(filePath: filePath, strength: strength)
            )

        case "saveRestoredPhotoCopy":
            let filePath = (payload["filePath"] as? String) ?? ""
            let strength = (payload["strength"] as? Double) ?? 0.75
            return try encodeSuccess(
                try await daemon.saveRestoredPhotoCopy(filePath: filePath, strength: strength)
            )

        case "exportSouvenirBookPdf":
            let dto = try decodePayload(SouvenirBookPayloadDTO.self, from: payload)
            return try encodeSuccess(try await daemon.exportSouvenirBookPdf(dto))

        case "exportArchivalInventory":
            let ruleID = payload["ruleID"] as? String
            let rel = payload["relativeSubfolderPath"] as? String
            let outDir = payload["outputDirectory"] as? String
            return try encodeSuccess(
                try await daemon.exportArchivalInventory(
                    ruleID: ruleID,
                    relativeSubfolderPath: rel,
                    outputDirectory: outDir
                )
            )

        case "analyzeFolderScans":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let rel = payload["relativeSubfolderPath"] as? String
            let forceIndex = (payload["forceIndex"] as? Bool) ?? false
            return try await encodeSuccess(
                daemon.photoIndex.analyzeScans(ruleID: ruleID, subfolder: rel, analyzeFirst: forceIndex)
            )

        case "findVisuallySimilarPhotos":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let anchorFilePath = (payload["anchorFilePath"] as? String) ?? ""
            let rel = payload["relativeSubfolderPath"] as? String
            let maxResults = (payload["maxResults"] as? Int) ?? 24
            let minSimilarityPct = (payload["minSimilarityPct"] as? Int) ?? 74
            return try await encodeSuccess(
                daemon.photoIndex.findSimilarPhotos(
                    to: anchorFilePath,
                    ruleID: ruleID,
                    subfolder: rel,
                    maxResults: maxResults,
                    minSimilarityPct: minSimilarityPct
                )
            )

        case "rotateMediaLossless":
            let filePaths = (payload["filePaths"] as? [String]) ?? []
            let degrees = (payload["degreesClockwise"] as? Int) ?? 90
            return try encodeSuccess(
                await daemon.rotateMediaLossless(
                    filePaths: filePaths,
                    degreesClockwise: degrees,
                    undoGroupID: payload["undoGroupID"] as? String
                )
            )

        case "startVoiceDictation":
            let language = (payload["language"] as? String) ?? "fr"
            return try encodeSuccess(await VoiceStoryController.shared.startDictation(language: language))

        case "stopVoiceDictation":
            return try encodeSuccess(VoiceStoryController.shared.stopDictation())

        case "exportPhotosNormalized":
            let filePaths = (payload["filePaths"] as? [String]) ?? []
            let destDir = payload["destinationDirectory"] as? String
            let format = (payload["format"] as? String) ?? "jpeg"
            let maxDim = payload["maxDimensionPx"] as? Int
            let alignDates = (payload["alignFilesystemDates"] as? Bool) ?? true
            let req = PhotoExportRequestDTO(
                filePaths: filePaths,
                destinationDirectory: destDir,
                format: format,
                maxDimensionPx: maxDim,
                alignFilesystemDates: alignDates
            )
            return try encodeSuccess(await daemon.exportPhotosNormalized(req))

        default:
            return encodeError("Unknown command: \(command)")
        }
    }

    private struct UndoneMetadata: Encodable {
        let kind = "metadata"
        let metadata: ApplyMetadataBatchResultDTO
    }

    private func json(_ payload: [String: Any]) throws -> String {
        String(decoding: try JSONSerialization.data(withJSONObject: payload), as: UTF8.self)
    }

    private func decodePayload<T: Decodable>(_ type: T.Type, from dict: [String: Any]) throws -> T {
        let data = try JSONSerialization.data(withJSONObject: dict)
        return try JSONDecoder().decode(T.self, from: data)
    }

    private struct SuccessEnvelope<Payload: Encodable>: Encodable {
        let ok: Bool
        let data: Payload
    }

    private struct ErrorEnvelope: Encodable {
        let ok: Bool
        let error: String
    }

    private func encodeSuccess<T: Encodable>(_ value: T) throws -> String {
        let data = try JSONEncoder().encode(SuccessEnvelope(ok: true, data: value))
        return String(decoding: data, as: UTF8.self)
    }

    private func encodeSuccess(_ result: CoreJSON) -> String {
        "{\"ok\":true,\"data\":\(result.text)}"
    }

    private func encodeError(_ message: String) -> String {
        guard let data = try? JSONEncoder().encode(ErrorEnvelope(ok: false, error: message)) else {
            return "{\"ok\":false,\"error\":\"Encoding error\"}"
        }
        return String(decoding: data, as: UTF8.self)
    }
}
