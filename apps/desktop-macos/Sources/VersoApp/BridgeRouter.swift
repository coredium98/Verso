import AppKit
import Foundation
import VersoCore
import VersoMetadata
import VersoSystem
import WebKit

@MainActor
final class BridgeRouter: NSObject, WKScriptMessageHandlerWithReply {
    private unowned let daemon: DaemonController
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
            return try encodeSuccess(await daemon.buildSnapshot())

        case "dismissError":
            return try encodeSuccess(await daemon.dismissError())

        case "reauthorizeFolder":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            return try encodeSuccess(await daemon.reauthorizeRuleFolder(ruleID: ruleID))

        case "openPrivacySettings":
            daemon.openFullDiskAccessSettings()
            return try encodeSuccess(["ok": true])

        case "previewWhitespaceCleanup":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let rel = payload["relativeSubfolderPath"] as? String
            let rawKinds = payload["kinds"] as? [String]
            return try encodeSuccess(
                await daemon.previewWhitespaceCleanup(
                    ruleID: ruleID,
                    relativeSubfolderPath: rel,
                    allowedKindNames: rawKinds
                )
            )

        case "executeWhitespaceCleanup":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let rel = payload["relativeSubfolderPath"] as? String
            let rawKinds = payload["kinds"] as? [String]
            return try encodeSuccess(
                await daemon.executeWhitespaceCleanup(
                    ruleID: ruleID,
                    relativeSubfolderPath: rel,
                    allowedKindNames: rawKinds
                )
            )

        case "previewSeriesAction":
            let dto = try decodePayload(SeriesActionPayloadDTO.self, from: payload)
            return try encodeSuccess(await daemon.previewSeriesAction(dto))

        case "executeSeriesAction":
            let dto = try decodePayload(SeriesActionPayloadDTO.self, from: payload)
            return try encodeSuccess(await daemon.executeSeriesAction(dto))

        case "previewCapitalizeFolders":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            return try encodeSuccess(await daemon.previewCapitalizeFolders(ruleID: ruleID))

        case "executeCapitalizeFolders":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let syncFilenames = (payload["syncFilenames"] as? Bool) ?? true
            return try encodeSuccess(
                await daemon.executeCapitalizeFolders(ruleID: ruleID, syncFilenames: syncFilenames)
            )

        case "previewNumberExisting":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let rel = payload["relativeSubfolderPath"] as? String
            return try encodeSuccess(
                await daemon.previewNumberExisting(ruleID: ruleID, relativeSubfolderPath: rel)
            )

        case "executeNumberExisting":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let rel = payload["relativeSubfolderPath"] as? String
            return try encodeSuccess(
                await daemon.executeNumberExisting(ruleID: ruleID, relativeSubfolderPath: rel)
            )

        case "previewRootInbox":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            return try encodeSuccess(await daemon.previewRootInbox(ruleID: ruleID))

        case "createSubfolder":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let folderName = (payload["folderName"] as? String) ?? ""
            return try encodeSuccess(await daemon.createSubfolder(ruleID: ruleID, folderName: folderName))

        case "applyRootInboxRouting":
            let dto = try decodePayload(ApplyInboxRoutingPayloadDTO.self, from: payload)
            return try encodeSuccess(await daemon.applyRootInboxRouting(dto))

        case "addIgnoredRootPrefix":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let prefix = (payload["prefix"] as? String) ?? ""
            return try encodeSuccess(await daemon.addIgnoredRootPrefix(ruleID: ruleID, prefix: prefix))

        case "removeIgnoredRootPrefix":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let prefix = (payload["prefix"] as? String) ?? ""
            return try encodeSuccess(await daemon.removeIgnoredRootPrefix(ruleID: ruleID, prefix: prefix))

        case "undoRename":
            let recordID = payload["recordID"] as? String
            return try encodeSuccess(await daemon.undoRename(recordID: recordID))

        case "undoLatestAction":
            return try encodeSuccess(await daemon.undoLatestAction())

        case "undoLatestBatch":
            return try encodeSuccess(await daemon.undoLatestBatch())

        case "pickAndAddFolder":
            let rawMode = (payload["targetMode"] as? String).flatMap(RuleTargetMode.init(rawValue:)) ?? .subfolders
            return try encodeSuccess(await daemon.pickAndAddFolder(defaultMode: rawMode))

        case "updateRule":
            let dto = try decodePayload(UpdateRulePayloadDTO.self, from: payload)
            return try encodeSuccess(await daemon.updateRule(dto))

        case "removeRule":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            return try encodeSuccess(await daemon.removeRule(ruleID: ruleID))

        case "setSubfolderOverride":
            let dto = try decodePayload(SetSubfolderOverridePayloadDTO.self, from: payload)
            return try encodeSuccess(await daemon.setSubfolderOverride(dto))

        case "removeSubfolderOverride":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let relativePath = (payload["relativePath"] as? String) ?? ""
            return try encodeSuccess(await daemon.removeSubfolderOverride(ruleID: ruleID, relativePath: relativePath))

        case "scanRuleNow":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let snap = await daemon.scanRuleNow(ruleID: ruleID)
            return try encodeSuccess(snap)

        case "setGlobalPause":
            let paused = (payload["paused"] as? Bool) ?? false
            return try encodeSuccess(await daemon.setGlobalPause(paused))

        case "setShowMenuBarExtra":
            let visible = (payload["visible"] as? Bool) ?? true
            return try encodeSuccess(await daemon.setShowMenuBarExtra(visible))

        case "setLaunchAtLogin":
            let enabled = (payload["enabled"] as? Bool) ?? false
            return try encodeSuccess(await daemon.setLaunchAtLogin(enabled))

        case "setLanguage":
            let language = (payload["language"] as? String) ?? "fr"
            return try encodeSuccess(await daemon.setLanguage(language))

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

        case "clearActivity":
            return try encodeSuccess(await daemon.clearActivity())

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

        case "suggestFaces":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let rel = payload["relativeSubfolderPath"] as? String
            return try encodeSuccess(await daemon.suggestFaces(ruleID: ruleID, relativeSubfolderPath: rel))

        case "approveFaceSuggestions":
            let dto = try decodePayload(ApproveFaceSuggestionsPayloadDTO.self, from: payload)
            return try encodeSuccess(await daemon.approveFaceSuggestions(dto))

        case "analyzeFolderPeople":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let rel = payload["relativeSubfolderPath"] as? String
            let forceIndex = (payload["forceIndex"] as? Bool) ?? false
            return try encodeSuccess(
                await daemon.analyzeFolderPeople(
                    ruleID: ruleID,
                    relativeSubfolderPath: rel,
                    forceIndex: forceIndex
                )
            )

        case "dismissAISuggestions":
            let keys = (payload["keys"] as? [String]) ?? []
            let kind = (payload["kind"] as? String) ?? "face"
            let count = daemon.dismissAISuggestions(keys: keys, kind: kind)
            return try encodeSuccess(["dismissedCount": count])

        case "getAIIndexStats":
            return try encodeSuccess(daemon.getAIIndexStats())

        case "clearAIIndex":
            return try encodeSuccess(daemon.clearAIIndex())

        case "getAIIndexProgress":
            return try encodeSuccess(daemon.getAIIndexProgress())

        case "setAIIndexPaused":
            let paused = (payload["paused"] as? Bool) ?? false
            return try encodeSuccess(daemon.setAIIndexPaused(paused))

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

        case "getMasterFilesLocked":
            return try encodeSuccess(daemon.getMasterFilesLocked())

        case "setMasterFilesLocked":
            let locked = (payload["locked"] as? Bool) ?? false
            return try encodeSuccess(await daemon.setMasterFilesLocked(locked))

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
            return try encodeSuccess(
                await daemon.analyzeFolderScans(
                    ruleID: ruleID,
                    relativeSubfolderPath: rel,
                    forceIndex: forceIndex
                )
            )

        case "findVisuallySimilarPhotos":
            let ruleID = (payload["ruleID"] as? String) ?? ""
            let anchorFilePath = (payload["anchorFilePath"] as? String) ?? ""
            let rel = payload["relativeSubfolderPath"] as? String
            let maxResults = (payload["maxResults"] as? Int) ?? 24
            let minSimilarityPct = (payload["minSimilarityPct"] as? Int) ?? 74
            return try encodeSuccess(
                await daemon.findVisuallySimilarPhotos(
                    ruleID: ruleID,
                    anchorFilePath: anchorFilePath,
                    relativeSubfolderPath: rel,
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

    private func encodeError(_ message: String) -> String {
        guard let data = try? JSONEncoder().encode(ErrorEnvelope(ok: false, error: message)) else {
            return "{\"ok\":false,\"error\":\"Encoding error\"}"
        }
        return String(decoding: data, as: UTF8.self)
    }
}
