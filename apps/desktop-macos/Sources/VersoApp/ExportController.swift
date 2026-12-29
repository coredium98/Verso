import AppKit
import UniformTypeIdentifiers
import VersoMetadata
import VersoSystem

/// Opens the panels of macOS to save albums, inventories and copies, or to read contacts.
@MainActor
final class ExportController {
    private let core: SharedCore
    private let folders: WatchedFolders
    private var text: AppText { AppText(language: folders.state.uiLanguage) }

    init(core: SharedCore, folders: WatchedFolders) {
        self.core = core
        self.folders = folders
    }

    func exportBook(_ payload: SouvenirBookPayloadDTO) async throws -> SouvenirBookResultDTO {
        guard let destination = await bookDestination(payload) else {
            return SouvenirBookResultDTO(outputPath: nil, pageCount: 0, photoCount: 0, cancelled: true)
        }
        return try await Task.detached(priority: .userInitiated) { [core] in
            try SouvenirBookExporter.exportPDF(payload: payload, destinationURL: destination, core: core)
        }.value
    }

    private func bookDestination(_ payload: SouvenirBookPayloadDTO) async -> URL? {
        if let path = payload.outputPath, !path.isEmpty {
            return URL(fileURLWithPath: path)
        }
        let name = payload.title
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "/", with: "-")
        let panel = NSSavePanel()
        panel.allowedContentTypes = [.pdf]
        panel.nameFieldStringValue = "\(name.isEmpty ? "Album-Verso" : name).pdf"
        panel.canCreateDirectories = true
        panel.prompt = text.exportPDF
        return await panel.ask() ? panel.url : nil
    }

    /// Without `ruleID`, the inventory covers every watched folder.
    func exportInventory(
        ruleID: String? = nil,
        subfolder: String? = nil,
        directory: String? = nil
    ) async throws -> ArchivalInventoryResultDTO {
        guard let destination = await folder(directory, prompt: text.exportInventoryHere) else {
            return ArchivalInventoryResultDTO(csvPath: nil, jsonPath: nil, photoCount: 0, cancelled: true)
        }
        let isEverything = ruleID?.isEmpty != false
        let ruleIDs = folders.state.folders.map(\.id).filter { isEverything || $0 == ruleID }
        let subfolder = subfolder?.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        let reader = MetadataReader(core: core)

        return try await Task.detached(priority: .userInitiated) { [core] in
            // A watched folder can be inside another one.
            var seen = Set<String>()
            let files = try ruleIDs
                .flatMap { try core.listMedia(ruleID: $0, subfolder: subfolder) }
                .filter { seen.insert($0.path).inserted }
            let items = await reader.read(files, maxConcurrency: 6)
            return try ArchivalInventoryExporter.export(items: items, toDirectory: destination)
        }.value
    }

    /// Makes copies that are ready to share. The originals do not change.
    func exportPhotos(_ request: PhotoExportRequestDTO) async -> PhotoExportResultDTO {
        let paths = request.filePaths.filter { !$0.isEmpty }
        let directory = request.destinationDirectory?.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !paths.isEmpty,
              let destination = await folder(
                  directory, prompt: text.exportHere, message: text.exportPhotosMessage
              )
        else {
            return PhotoExportResultDTO(
                exportedCount: 0, failedCount: 0, destinationDirectory: nil, firstError: nil
            )
        }
        return await Task.detached(priority: .userInitiated) { [core] in
            PhotoExportEngine.exportBatch(
                filePaths: paths,
                toDirectory: destination.standardizedFileURL,
                format: request.format,
                maxDimensionPx: request.maxDimensionPx,
                alignFilesystemDates: request.alignFilesystemDates,
                core: core
            )
        }.value
    }

    /// Reads the names in the file that Google, Outlook or another service made.
    func importContacts(_ path: String? = nil) async throws -> CoreJSON {
        var file = path.flatMap { $0.isEmpty ? nil : $0 }
        if file == nil {
            let panel = NSOpenPanel()
            panel.allowedContentTypes = [.vCard, .commaSeparatedText]
            panel.prompt = text.importContactsHere
            panel.message = text.importContactsMessage
            file = await panel.ask() ? panel.url?.path : nil
        }
        return try await core.inBackground { [file] core in
            guard let file else { return try core.callJSON("getContactList", [String: String]()) }
            return try core.callJSON("useContactsFile", file)
        }
    }

    // MARK: - Questions for the family

    /// The core writes the files. It gets the pictures from macOS, which opens more formats.
    func createQuestionnaire(_ request: QuestionnaireRequest) async throws -> CoreJSON {
        guard let destination = await folder(
            request.folder, prompt: text.createHere, message: text.questionnaireFolder
        ) else {
            return CoreJSON(text: #"{"files":[],"photoCount":0,"skippedCount":0}"#)
        }
        return try await core.inBackground { core in
            let pictures = FileManager.default.temporaryDirectory
                .appendingPathComponent("verso-questionnaire-\(UUID().uuidString)", isDirectory: true)
            defer { try? FileManager.default.removeItem(at: pictures) }
            try FileManager.default.createDirectory(at: pictures, withIntermediateDirectories: true)
            var request = request
            request.folder = destination.path
            request.pictures = QuestionnaireRequest.copies(of: request.filePaths, in: pictures)
            return try core.callJSON("writeQuestionnaire", request)
        }
    }

    /// Without a text, a file or a code, the person chooses the file. Nothing when they cancel.
    func readQuestionnaire(_ source: AnswerSource) async throws -> CoreJSON {
        var source = source
        if source.isMissing {
            let panel = NSOpenPanel()
            panel.allowedContentTypes = [.plainText, .pdf]
            panel.prompt = text.openAnswers
            panel.message = text.openAnswersMessage
            guard await panel.ask(), let file = panel.url else { return CoreJSON(text: "null") }
            source.filePath = file.path
        }
        return try await core.inBackground { [source] in try $0.callJSON("readQuestionnaire", source) }
    }

    // MARK: - Contacts

    /// Names of Contacts, then those of the files that the person imported.
    func searchContacts(_ query: String) async -> [String] {
        async let ofTheMac = AppleContactsService.search(query)
        let imported = try? await importedContacts(matching: query)
        let known = await ofTheMac
        let keys = Set(known.map(AppleContactsService.normalizedComparisonKey))
        return known + (imported ?? []).filter { !keys.contains(AppleContactsService.normalizedComparisonKey($0)) }
    }

    func importedContacts(matching query: String) async throws -> [String] {
        try await core.inBackground { try $0.call("searchImportedContacts", query) }
    }

    /// Asks where to keep the second copy of the watched folders.
    func chooseBackupFolder(_ path: String? = nil) async throws -> CoreJSON {
        guard let folder = await folder(
            path, prompt: text.backUpHere, message: text.backUpHereMessage, startingIn: "/Volumes"
        ) else {
            return try await core.inBackground { try $0.callJSON("getBackupStatus", [String: String]()) }
        }
        return try await core.inBackground { try $0.callJSON("useBackupFolder", folder.path) }
    }

    /// Asks where to copy the photos of the last backup.
    func restoreEverything(_ path: String? = nil) async throws -> CoreJSON {
        guard let folder = await folder(path, prompt: text.restoreHere, message: text.restoreHereMessage) else {
            return try await core.inBackground { try $0.callJSON("getBackupStatus", [String: String]()) }
        }
        return try await core.inBackground { try $0.callJSON("restoreBackupTo", folder.path) }
    }

    /// The folder that the command names. Without one, the person chooses it, or cancels.
    private func folder(
        _ path: String?,
        prompt: String,
        message: String? = nil,
        startingIn directory: String? = nil
    ) async -> URL? {
        if let path, !path.isEmpty {
            return URL(fileURLWithPath: path, isDirectory: true)
        }
        let panel = NSOpenPanel.forFolders(prompt: prompt)
        panel.message = message ?? ""
        panel.directoryURL = directory.map { URL(fileURLWithPath: $0, isDirectory: true) }
        return await panel.ask() ? panel.url : nil
    }
}
