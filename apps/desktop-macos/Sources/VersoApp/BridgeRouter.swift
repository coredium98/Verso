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

        let payload = CommandPayload(values: (body["payload"] as? [String: Any]) ?? [:])

        Task { @MainActor in
            do {
                let jsonString = try await dispatch(command: command, payload: payload)
                replyHandler(jsonString, nil)
            } catch {
                replyHandler(encodeError(explain(error)), nil)
            }
        }
    }

    /// The text of the problem. When an access is missing, an alert also offers to change it.
    private func explain(_ error: any Error) -> String {
        let text = AppText(language: daemon.language)
        if let refusal = error as? PrivacyRefusal {
            PrivacyAlert.show(refusal.access, text: text, on: windowController?.window)
        }
        return text.message(for: error)
    }

    private func dispatch(command: String, payload: CommandPayload) async throws -> String {
        switch command {
        case "getSnapshot":
            windowController?.markFrontendReady()
            return encodeSuccess(try await folders.snapshot())

        // The core answers these without changing what the interface shows of the folders.
        case "previewWhitespaceCleanup", "previewSeriesAction", "previewCapitalizeFolders",
             "previewNumberExisting", "previewRootInbox", "getMasterFilesLocked", "searchPlaces",
             "viewPhotos", "estimatePhotoDate", "findEvents", "answerEvent", "findEventPlace", "findSharedDetails", "findPrintedDates",
             "readDates", "getDrafts", "readStory", "findKnownPlaces", "suggestPhotoDetails", "suggestFolderDetails", "findDateProblems",
             "getPhotoVoice", "getBackupStatus", "startBackup", "stopBackup",
             "saveCroppedCopy", "setBackupOptions", "findLostPhotos", "restorePhotos", "getContactList", "clearContacts", "getQuestionnaires":
            return encodeSuccess(try await folders.forward(command, payload: payload.json()))

        case "saveDraft":
            let answer = try await folders.forward(command, payload: payload.json())
            await daemon.drafts.reload()
            return encodeSuccess(answer)

        // The answer is the new state of the app, which the interface then shows.
        case "dismissError", "updateRule", "removeRule", "setSubfolderOverride", "removeSubfolderOverride",
             "scanRuleNow", "createSubfolder", "applyRootInboxRouting",
             "executeWhitespaceCleanup", "executeSeriesAction", "executeCapitalizeFolders",
             "executeNumberExisting", "renamePhoto", "movePhotos", "trashPhotos", "undoRename", "undoLatestBatch", "clearActivity",
             "setGlobalPause", "setShowMenuBarExtra", "setLanguage", "setPreferences", "setBirthYear", "setBirthYears", "setDeathYear", "setPrintedDatesChoice",
             "createAlbum", "renameAlbum", "removeAlbum", "addPhotosToAlbum", "removePhotosFromAlbum",
             "removePhotoVoice":
            return encodeSuccess(try await folders.forwardChange(command, payload: payload.json()))

        // The answer only holds a part of what changed.
        case "setMasterFilesLocked", "addIgnoredRootPrefix", "removeIgnoredRootPrefix", "restoreSettings":
            let answer = try await folders.forwardChange(command, payload: payload.json())
            folders.pushSnapshot()
            return encodeSuccess(answer)

        case "setLaunchAtLogin":
            try await folders.setLaunchAtLogin(payload.required("enabled"))
            return encodeSuccess(try await folders.snapshot())

        case "pickAndAddFolder":
            let mode: String? = try payload.optional("targetMode")
            let targetMode = mode.flatMap(WatchedFolders.TargetMode.init(rawValue:)) ?? .subfolders
            await daemon.pickAndAddFolder(targetMode: targetMode)
            return encodeSuccess(try await folders.snapshot())

        case "reauthorizeFolder":
            await daemon.reauthorizeFolder(try payload.required("ruleID"))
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
            let path: String = try payload.required("filePath")
            return try encodeSuccess(await daemon.photos.inspect(path))

        case "listFolderMedia":
            let ruleID: String = try payload.required("ruleID")
            let rel: String? = try payload.optional("relativeSubfolderPath")
            let recursive: Bool = try payload.optional("recursive") ?? (rel == nil || rel?.isEmpty == true)
            let fastOnly: Bool = try payload.optional("fastOnly") ?? false
            return try encodeSuccess(
                await daemon.photos.list(
                    ruleID: ruleID,
                    subfolder: rel,
                    recursive: recursive,
                    fastOnly: fastOnly
                )
            )

        case "applyMetadataBatch":
            let dto = try payload.decode(ApplyMetadataBatchPayloadDTO.self)
            return try encodeSuccess(await daemon.photos.apply(dto))

        case "undoMetadataBatch":
            return try encodeSuccess(await daemon.photos.undo())

        case "quickLookMedia":
            let path: String = try payload.required("filePath")
            QuickLookController.shared.toggle([path])
            return try encodeSuccess(["ok": true])

        case "revealInFinder":
            let path: String = try payload.required("path")
            daemon.revealInFinder(path: path)
            return try encodeSuccess(["ok": true])

        case "listPhotoApps":
            return try encodeSuccess(PhotoApps.withIcons(PhotoApps.apps(for: payload.required("filePaths"))))

        case "openPhotosWith":
            try await PhotoApps.open(
                payload.required("filePaths"),
                with: payload.optional("appID"),
                text: AppText(language: daemon.language)
            )
            return try encodeSuccess(["ok": true])

        case "copyToClipboard":
            let text: String = try payload.required("text")
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(text, forType: .string)
            return try encodeSuccess(["ok": true])

        case "updateWindow":
            windowController?.apply(try payload.decode(WindowUpdate.self))
            return try encodeSuccess(["ok": true])

        case "detectFaces":
            let filePath: String = try payload.required("filePath")
            return try encodeSuccess(await daemon.photos.detectFaces(in: filePath))

        case "searchContacts":
            let query: String = try payload.required("query")
            return try encodeSuccess(await daemon.exports.searchContacts(query))

        case "findBirthYears":
            let request = try payload.decode(BirthYearsRequest.self)
            return try await encodeSuccess(daemon.exports.findBirthYears(request))

        case "createContact":
            let dto = try payload.decode(CreateContactPayloadDTO.self)
            return try encodeSuccess(await AppleContactsService.createContact(dto))

        case "approveFaceSuggestions":
            let dto = try payload.decode(ApproveFaceSuggestionsPayloadDTO.self)
            return try encodeSuccess(await daemon.photos.approveFaces(dto))

        case "analyzeFolderPeople":
            let ruleID: String = try payload.required("ruleID")
            let rel: String? = try payload.optional("relativeSubfolderPath")
            let forceIndex: Bool = try payload.optional("forceIndex") ?? false
            return try await encodeSuccess(
                daemon.photoIndex.analyzePeople(ruleID: ruleID, subfolder: rel, analyzeFirst: forceIndex)
            )

        case "dismissAISuggestions":
            let keys: [String] = try payload.required("keys")
            return try await encodeSuccess(["dismissedCount": daemon.photoIndex.dismissSuggestions(keys)])

        case "getAIIndexStats":
            return try await encodeSuccess(daemon.photoIndex.stats())

        case "clearAIIndex":
            return try await encodeSuccess(daemon.photoIndex.clear())

        case "getAIIndexProgress":
            return try encodeSuccess(daemon.photoIndex.progress)

        case "setAIIndexPaused":
            let paused: Bool = try payload.required("paused")
            return try encodeSuccess(daemon.photoIndex.setPaused(paused))

        case "splitFlatbedScan":
            let filePath: String = try payload.required("filePath")
            return try encodeSuccess(try await daemon.photos.splitScan(filePath))

        case "previewPhotoRestoration":
            let filePath: String = try payload.required("filePath")
            let strength: Double = try payload.optional("strength") ?? 0.75
            return try encodeSuccess(
                try await daemon.photos.previewRestoration(of: filePath, strength: strength)
            )

        case "saveRestoredPhotoCopy":
            let filePath: String = try payload.required("filePath")
            let strength: Double = try payload.optional("strength") ?? 0.75
            return try encodeSuccess(
                try await daemon.photos.saveRestoredCopy(of: filePath, strength: strength)
            )

        case "exportSouvenirBookPdf":
            let dto = try payload.decode(SouvenirBookPayloadDTO.self)
            return try encodeSuccess(try await daemon.exports.exportBook(dto))

        case "exportArchivalInventory":
            let ruleID: String? = try payload.optional("ruleID")
            let rel: String? = try payload.optional("relativeSubfolderPath")
            let outDir: String? = try payload.optional("outputDirectory")
            return try encodeSuccess(
                try await daemon.exports.exportInventory(
                    ruleID: ruleID,
                    subfolder: rel,
                    directory: outDir
                )
            )

        case "createQuestionnaire":
            let request = try payload.decode(QuestionnaireRequest.self)
            return try await encodeSuccess(daemon.exports.createQuestionnaire(request))

        case "readQuestionnaire":
            let source = try payload.decode(AnswerSource.self)
            return try await encodeSuccess(daemon.exports.readQuestionnaire(source))

        case "importContacts":
            return try await encodeSuccess(
                daemon.exports.importContacts(payload.optional("filePath"))
            )

        case "chooseBackupFolder":
            return try await encodeSuccess(
                daemon.exports.chooseBackupFolder(payload.optional("folderPath"))
            )

        case "restoreEverything":
            return try await encodeSuccess(
                daemon.exports.restoreEverything(payload.optional("folderPath"))
            )

        case "analyzeFolderScans":
            let ruleID: String = try payload.required("ruleID")
            let rel: String? = try payload.optional("relativeSubfolderPath")
            let forceIndex: Bool = try payload.optional("forceIndex") ?? false
            return try await encodeSuccess(
                daemon.photoIndex.analyzeScans(ruleID: ruleID, subfolder: rel, analyzeFirst: forceIndex)
            )

        case "findVisuallySimilarPhotos":
            let ruleID: String = try payload.required("ruleID")
            let anchorFilePath: String = try payload.required("anchorFilePath")
            let rel: String? = try payload.optional("relativeSubfolderPath")
            let maxResults: Int = try payload.optional("maxResults") ?? 24
            let minSimilarityPct: Int = try payload.optional("minSimilarityPct") ?? 74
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
            let filePaths: [String] = try payload.required("filePaths")
            let degrees: Int = try payload.required("degreesClockwise")
            let undoGroup: String? = try payload.optional("undoGroupID")
            return try encodeSuccess(
                await daemon.photos.rotate(
                    filePaths,
                    degreesClockwise: degrees,
                    undoGroup: undoGroup
                )
            )

        case "startVoiceDictation":
            let language: String = try payload.required("language")
            do {
                let keepsVoice = try await daemon.startStory(language: language, photo: payload.optional("filePath"))
                return try encodeSuccess(VoiceDictationStartResultDTO(started: true, keepsVoice: keepsVoice))
            } catch {
                return try encodeSuccess(VoiceDictationStartResultDTO(started: false, error: explain(error)))
            }

        case "stopVoiceDictation":
            return try encodeSuccess(await daemon.finishStory())

        case "sendToApplePhotos":
            return try encodeSuccess(
                try await daemon.applePhotos.send(
                    payload.required("filePaths"),
                    toAlbum: payload.optional("album")
                )
            )

        case "exportPhotosNormalized":
            let request = try payload.decode(PhotoExportRequestDTO.self)
            return try encodeSuccess(await daemon.exports.exportPhotos(request))

        default:
            return encodeError("Unknown command: \(command)")
        }
    }

    private struct UndoneMetadata: Encodable {
        let kind = "metadata"
        let metadata: ApplyMetadataBatchResultDTO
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
