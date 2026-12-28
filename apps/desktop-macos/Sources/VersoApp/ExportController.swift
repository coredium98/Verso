import AppKit
import UniformTypeIdentifiers
import VersoMetadata
import VersoSystem

/// Saves albums, inventories and copies of photos where the person chooses.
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
        let roots = folders.state.folders.filter { isEverything || $0.id == ruleID }.map(\.url)
        let subfolder = subfolder?.trimmingCharacters(in: CharacterSet(charactersIn: "/ ")) ?? ""
        let reader = MetadataReader(core: core)

        return try await Task.detached(priority: .userInitiated) { [core] in
            // A watched folder can be inside another one.
            var seen = Set<String>()
            let files = try roots
                .flatMap { root in
                    let folder = subfolder.isEmpty
                        ? root
                        : root.appendingPathComponent(subfolder, isDirectory: true)
                    return try core.listMedia(root: root, folder: folder, recursive: true)
                }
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

    /// The folder that the command names. Without one, the person chooses it, or cancels.
    private func folder(_ path: String?, prompt: String, message: String? = nil) async -> URL? {
        if let path, !path.isEmpty {
            return URL(fileURLWithPath: path, isDirectory: true)
        }
        let panel = NSOpenPanel.forFolders(prompt: prompt)
        panel.message = message ?? ""
        return await panel.ask() ? panel.url : nil
    }
}
