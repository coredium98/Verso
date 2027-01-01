import AppKit
import UniformTypeIdentifiers
import VersoMetadata
import VersoSystem

/// Everyone in a folder or an album, or only some people. The contacts are added here.
struct BirthYearsRequest: Codable, Sendable {
    let ruleID: String?
    let relativeSubfolderPath: String?
    let names: [String]?
    let ask: Bool?
    var contacts: [AppleContactsService.Card] = []
    var relations: [AppleContactsService.Relation] = []
    var canAsk = false

    private enum CodingKeys: String, CodingKey {
        case ruleID, relativeSubfolderPath, names, ask, contacts, relations, canAsk
    }

    /// Only what the contacts say of these people.
    init(names: [String]) {
        (ruleID, relativeSubfolderPath, ask) = (nil, nil, nil)
        self.names = names
    }

    /// Everyone in the photos of a folder. macOS asks the person if Verso can read the contacts.
    init(askingFor ruleID: String, subfolder: String?) {
        (self.ruleID, relativeSubfolderPath, names, ask) = (ruleID, subfolder, nil, true)
    }

    init(from decoder: any Decoder) throws {
        let sent = try decoder.container(keyedBy: CodingKeys.self)
        ruleID = try sent.decodeIfPresent(String.self, forKey: .ruleID)
        relativeSubfolderPath = try sent.decodeIfPresent(String.self, forKey: .relativeSubfolderPath)
        names = try sent.decodeIfPresent([String].self, forKey: .names)
        ask = try sent.decodeIfPresent(Bool.self, forKey: .ask)
    }
}

/// What a folder asks from the person. The contacts and the face model of the Mac are added here.
struct FolderTodoRequest: Codable, Sendable {
    let ruleID: String
    let relativeSubfolderPath: String?
    /// The rows in the order that is already on screen: it does not move while the person works.
    let kept: [String]?
    var faceModel = PhotoIndexer.model
    var contacts: [AppleContactsService.Card] = []
    var relations: [AppleContactsService.Relation] = []
    var canAsk = false

    private enum CodingKeys: String, CodingKey {
        case ruleID, relativeSubfolderPath, kept, faceModel, contacts, relations, canAsk
    }

    init(ruleID: String, subfolder: String?, kept: [String]) {
        (self.ruleID, relativeSubfolderPath, self.kept) = (ruleID, subfolder, kept)
    }

    init(from decoder: any Decoder) throws {
        let sent = try decoder.container(keyedBy: CodingKeys.self)
        ruleID = try sent.decode(String.self, forKey: .ruleID)
        relativeSubfolderPath = try sent.decodeIfPresent(String.self, forKey: .relativeSubfolderPath)
        kept = try sent.decodeIfPresent([String].self, forKey: .kept)
    }
}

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

    /// The person chooses where the core writes the files.
    func createQuestionnaire(_ request: QuestionnaireRequest) async throws -> CoreJSON {
        guard let destination = await folder(
            request.folder, prompt: text.createHere, message: text.questionnaireFolder
        ) else {
            return CoreJSON(text: #"{"files":[],"photoCount":0,"skippedCount":0}"#)
        }
        var request = request
        request.folder = destination.path
        return try await core.inBackground { [request] in try $0.callJSON("writeQuestionnaire", request) }
    }

    /// Without a text, a file or a code, the person chooses the file. Nothing when they cancel.
    func readQuestionnaire(_ source: AnswerSource) async throws -> CoreJSON {
        var source = source
        if source.isMissing {
            let panel = NSOpenPanel()
            panel.allowedContentTypes = [.plainText, .pdf, .html]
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

    /// The birth years that Contacts and the imported files give to the people of the photos.
    func findBirthYears(_ request: BirthYearsRequest) async throws -> CoreJSON {
        var request = request
        // Only a click opens the question of macOS, or tells where to change an old answer.
        if request.ask == true { try await PrivacyAccess.contacts.require() }
        (request.contacts, request.relations) = await AppleContactsService.birthCards()
        request.canAsk = PrivacyAccess.contacts.status != .allowed
        return try await core.inBackground { [request] in try $0.callJSON("findBirthYears", request) }
    }

    /// The mistakes, the questions and the suggestions of a folder, in one list.
    func findFolderTodo(_ request: FolderTodoRequest) async throws -> CoreJSON {
        var request = request
        (request.contacts, request.relations) = await AppleContactsService.birthCards()
        request.canAsk = PrivacyAccess.contacts.status != .allowed
        return try await core.inBackground { [request] in try $0.callJSON("findFolderTodo", request) }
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
