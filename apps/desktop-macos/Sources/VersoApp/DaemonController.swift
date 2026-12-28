import AppKit
import Contacts
import Foundation
import UniformTypeIdentifiers
import VersoMetadata
import VersoSystem

/// Connects the interface and the menus to the shared core and to the services of macOS.
@MainActor
final class DaemonController {
    let folders: WatchedFolders
    /// Rust core shared with the Windows app. The only writer of photo metadata.
    private let core: SharedCore
    private(set) lazy var photoIndex = PhotoIndexController(core: core) { [weak self] in
        self?.folders.state.folders ?? []
    }
    private var snapshotObservers: [UUID: (CoreJSON) -> Void] = [:]
    private var mediaBatchObservers: [UUID: (MediaMetadataBatchEventDTO) -> Void] = [:]
    private var stateChangeObservers: [UUID: () -> Void] = [:]
    private var mediaStreamTask: Task<Void, Never>?
    /// Last known answer of the core, so menus never wait for a running edit.
    private var canUndoMetadata: Bool

    init(directory: URL = DaemonController.supportDirectory) {
        let prefersFrench = Locale.preferredLanguages.first?.lowercased().hasPrefix("fr") == true
        core = SharedCore(directory: directory, language: prefersFrench ? "fr" : "en")
        folders = WatchedFolders(core: core)
        canUndoMetadata = core.canUndoMetadata
        folders.onStateChange = { [weak self] state in
            if !state.showMenuBarExtra {
                // Without its menu bar icon, the app must stay reachable in the Dock.
                NSApp.setActivationPolicy(.regular)
            }
            self?.stateChangeObservers.values.forEach { $0() }
        }
        folders.onSnapshot = { [weak self] snapshot in
            self?.snapshotObservers.values.forEach { $0(snapshot) }
        }
        photoIndex.start()
    }

    private static var supportDirectory: URL {
        let folders = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)
        let support = folders.first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support")
        return support.appendingPathComponent("Verso", isDirectory: true)
    }

    func shutdown() {
        mediaStreamTask?.cancel()
        mediaStreamTask = nil
        photoIndex.stop()
        folders.stop()
    }

    /// Without a window, only the icon in the menu bar stays.
    func hideFromDockWhenIdle() {
        // The window that closes is still visible now.
        Task {
            guard folders.state.showMenuBarExtra,
                  !NSApp.windows.contains(where: { $0.isVersoWindow && ($0.isVisible || $0.isMiniaturized) })
            else { return }
            NSApp.setActivationPolicy(.accessory)
        }
    }

    var language: String { folders.state.uiLanguage }
    var hasUndoableActivity: Bool { folders.state.hasRenames || canUndoMetadata }

    func addObserver(_ handler: @escaping (CoreJSON) -> Void) -> UUID {
        let token = UUID()
        snapshotObservers[token] = handler
        return token
    }

    func removeObserver(_ token: UUID) {
        snapshotObservers.removeValue(forKey: token)
    }

    @discardableResult
    func addMediaBatchObserver(_ handler: @escaping (MediaMetadataBatchEventDTO) -> Void) -> UUID {
        let token = UUID()
        mediaBatchObservers[token] = handler
        return token
    }

    func removeMediaBatchObserver(_ token: UUID) {
        mediaBatchObservers.removeValue(forKey: token)
    }

    @discardableResult
    func addStateChangeObserver(_ handler: @escaping () -> Void) -> UUID {
        let token = UUID()
        stateChangeObservers[token] = handler
        return token
    }

    func removeStateChangeObserver(_ token: UUID) {
        stateChangeObservers.removeValue(forKey: token)
    }


    // MARK: - Folders

    /// Asks for folders to watch. Returns the last one.
    @discardableResult
    func pickAndAddFolder(targetMode: WatchedFolders.TargetMode = .subfolders) async -> String? {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = true
        panel.prompt = language == "en" ? "Watch Folder" : "Surveiller"

        guard await panel.ask() else { return nil }
        return await addFolders(panel.urls, targetMode: targetMode)
    }

    @discardableResult
    func addFolders(_ urls: [URL], targetMode: WatchedFolders.TargetMode = .subfolders) async -> String? {
        let added = await folders.add(urls, targetMode: targetMode)
        if added != nil {
            photoIndex.start()
        }
        return added
    }

    func reauthorizeFolder(_ id: String) async {
        guard let folder = folders.folder(id) else { return }
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.allowsMultipleSelection = false
        panel.directoryURL = folder.url
        panel.prompt = language == "en" ? "Grant Access" : "Autoriser l'accès"

        guard await panel.ask(), let url = panel.url else { return }
        await folders.reopen(id, at: url)
        photoIndex.start()
    }

    func togglePause() async {
        await folders.change("setGlobalPause", ["paused": !folders.state.isGloballyPaused])
    }

    func toggleMenuBarExtra() async {
        await folders.change("setShowMenuBarExtra", ["visible": !folders.state.showMenuBarExtra])
    }

    func openFullDiskAccessSettings() {
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles") {
            NSWorkspace.shared.open(url)
        }
    }

    func revealInFinder(path: String) {
        let url = URL(fileURLWithPath: path)
        var isDir: ObjCBool = false
        if FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir) {
            if isDir.boolValue {
                NSWorkspace.shared.open(url)
            } else {
                NSWorkspace.shared.activateFileViewerSelecting([url])
            }
        }
    }


    // MARK: - Photos

    func inspectMedia(filePath: String) async -> MediaMetadataSummary? {
        await MetadataReader(core: core).read([(filePath, "")]).first
    }

    /// Lists the photos and videos of a watched folder or of one of its subfolders.
    ///
    /// With `fastOnly`, answers at once with what is already known, never downloads a photo from
    /// iCloud, and sends the rest in batches.
    func listFolderMedia(
        ruleID: String,
        relativeSubfolderPath: String?,
        recursive: Bool = true,
        fastOnly: Bool = false
    ) async -> [MediaMetadataSummary] {
        guard let root = folders.folder(ruleID)?.url else { return [] }
        let subfolder = relativeSubfolderPath ?? ""
        let directory = subfolder.isEmpty ? root : root.appendingPathComponent(subfolder, isDirectory: true)
        let reader = MetadataReader(core: core)
        let findFiles = { @Sendable in
            recursive
                ? MediaFiles.recursive(under: directory, rootPath: root.path)
                : MediaFiles.direct(in: directory.path, relativeFolder: subfolder)
        }

        guard fastOnly else {
            return await Task.detached(priority: .userInitiated) {
                MediaFiles.sorted(await reader.read(findFiles()))
            }.value
        }
        mediaStreamTask?.cancel()
        let items = await Task.detached(priority: .userInitiated) {
            MediaFiles.sorted(reader.known(findFiles()))
        }.value
        let unread = items.filter { !$0.metadataLoaded }.map { ($0.filePath, $0.relativeFolder) }
        if !unread.isEmpty {
            startBackgroundMetadataStream(ruleID: ruleID, candidates: unread)
        }
        return items
    }

    private func startBackgroundMetadataStream(
        ruleID: String,
        candidates: [(path: String, relativeFolder: String)]
    ) {
        mediaStreamTask?.cancel()
        let reader = MetadataReader(core: core)
        mediaStreamTask = Task { @MainActor [weak self] in
            let chunkSize = 24
            var offset = 0
            while offset < candidates.count {
                if Task.isCancelled { return }
                let end = min(offset + chunkSize, candidates.count)
                let slice = Array(candidates[offset..<end])
                offset = end

                let inspected = await Task.detached(priority: .utility) {
                    MediaFiles.sorted(await reader.read(slice, maxConcurrency: 6))
                }.value

                if Task.isCancelled { return }
                guard let self else { return }
                let event = MediaMetadataBatchEventDTO(
                    ruleID: ruleID,
                    items: inspected,
                    isComplete: offset >= candidates.count
                )
                for observer in self.mediaBatchObservers.values {
                    observer(event)
                }
            }
        }
    }

    /// Applies one metadata patch to every selected photo.
    func applyMetadataBatch(_ payload: ApplyMetadataBatchPayloadDTO) async -> ApplyMetadataBatchResultDTO {
        let edits = payload.filePaths.map { SharedCore.MetadataEdit(path: $0, patch: payload.patch) }
        let group = payload.undoGroupID ?? UUID().uuidString
        return await editPhotos(count: edits.count) { core in
            try core.applyMetadata(edits, undoGroup: group)
        }
    }

    /// Reverts the latest metadata action, rotations and approved faces included.
    func undoMetadataBatch() async -> ApplyMetadataBatchResultDTO {
        await editPhotos(count: 0) { try $0.undoMetadata() }
    }

    /// Reverts the most recent action, whether it renamed photos or changed their metadata.
    func undoLatestAction() async throws -> UndoLatestActionResultDTO {
        let kind: String? = try await core.inBackground { try $0.call("latestActionKind", Optional<Int>.none) }
        switch kind {
        case "rename":
            return .rename(snapshot: try await folders.forwardChange("undoLatestBatch", payload: "{}"))
        case "metadata":
            return .metadata(await undoMetadataBatch())
        default:
            return .none
        }
    }

    /// Single path for every change made inside photos. The core refuses it when the person
    /// protected the original files. The changed photos are then read again.
    private func editPhotos(
        count: Int,
        operation: @escaping @Sendable (SharedCore) throws -> [SharedCore.FileOutcome]
    ) async -> ApplyMetadataBatchResultDTO {
        let result: ApplyMetadataBatchResultDTO
        do {
            result = try await core.inBackground { core in
                let outcomes = try operation(core)
                let edited = outcomes.filter { $0.error == nil }.map(\.path)
                let failure = outcomes.first { $0.error != nil }
                return ApplyMetadataBatchResultDTO(
                    updatedCount: edited.count,
                    failedCount: outcomes.count - edited.count,
                    firstError: failure.map {
                        "\(URL(fileURLWithPath: $0.path).lastPathComponent): \($0.error?.detail ?? "")"
                    },
                    firstErrorCode: failure?.error?.code,
                    canUndoMetadata: core.canUndoMetadata,
                    updatedItems: MetadataReader(core: core).readAgain(edited)
                )
            }
        } catch {
            result = ApplyMetadataBatchResultDTO(
                updatedCount: 0,
                failedCount: count,
                firstError: error.localizedDescription,
                canUndoMetadata: (try? await core.inBackground { $0.canUndoMetadata }) ?? false
            )
            folders.pushSnapshot()
        }
        canUndoMetadata = result.canUndoMetadata
        return result
    }

    func searchPlaces(query: String, language: String) async -> [PlaceSuggestionDTO] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= 3 else { return [] }
        return await Self.fetchNominatimPlaces(trimmedQuery: trimmed, language: language)
    }

    private struct NominatimAddressPayload: Decodable, Sendable {
        let tourism: String?
        let museum: String?
        let amenity: String?
        let leisure: String?
        let historic: String?
        let building: String?
        let neighbourhood: String?
        let suburb: String?
        let city: String?
        let town: String?
        let village: String?
        let municipality: String?
        let state: String?
        let country: String?
    }

    private struct NominatimResultPayload: Decodable, Sendable {
        let place_id: Int
        let name: String?
        let display_name: String
        let lat: String
        let lon: String
        let address: NominatimAddressPayload?
    }

    private nonisolated static func firstNonEmptyString(_ candidates: [String?]) -> String? {
        for candidate in candidates {
            if let value = candidate?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty {
                return value
            }
        }
        return nil
    }

    private nonisolated static func fetchNominatimPlaces(
        trimmedQuery: String,
        language: String
    ) async -> [PlaceSuggestionDTO] {
        guard var components = URLComponents(string: "https://nominatim.openstreetmap.org/search") else {
            return []
        }
        components.queryItems = [
            URLQueryItem(name: "format", value: "jsonv2"),
            URLQueryItem(name: "addressdetails", value: "1"),
            URLQueryItem(name: "limit", value: "6"),
            URLQueryItem(name: "q", value: trimmedQuery)
        ]
        guard let url = components.url else { return [] }

        var request = URLRequest(url: url)
        request.timeoutInterval = 8
        request.setValue("Verso/1.0 (https://github.com/coredium98/Verso)", forHTTPHeaderField: "User-Agent")
        request.setValue(language == "en" ? "en" : "fr", forHTTPHeaderField: "Accept-Language")

        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                return []
            }
            let decoded = try JSONDecoder().decode([NominatimResultPayload].self, from: data)
            var results: [PlaceSuggestionDTO] = []
            results.reserveCapacity(decoded.count)

            for item in decoded {
                guard let lat = Double(item.lat), let lon = Double(item.lon) else { continue }
                let addr = item.address
                let city = firstNonEmptyString([
                    addr?.city,
                    addr?.town,
                    addr?.village,
                    addr?.municipality
                ]) ?? ""
                let state = addr?.state ?? ""
                let country = addr?.country ?? ""
                let poiCandidate = firstNonEmptyString([
                    item.name,
                    addr?.museum,
                    addr?.tourism,
                    addr?.historic,
                    addr?.amenity,
                    addr?.leisure,
                    addr?.building
                ])
                let sublocation: String?
                if let poi = poiCandidate,
                   poi.caseInsensitiveCompare(city) != .orderedSame,
                   poi.caseInsensitiveCompare(country) != .orderedSame {
                    sublocation = poi
                } else {
                    sublocation = nil
                }
                let resolvedCity = city.isEmpty ? (sublocation ?? trimmedQuery) : city
                results.append(
                    PlaceSuggestionDTO(
                        id: "osm:\(item.place_id)",
                        label: item.display_name,
                        city: resolvedCity,
                        state: state,
                        country: country,
                        sublocation: sublocation,
                        latitude: lat,
                        longitude: lon,
                        source: "openstreetmap"
                    )
                )
            }
            return results
        } catch {
            return []
        }
    }

    func detectFaces(filePath: String) async -> [FaceRegion] {
        await BlockingWork.run { FaceDetector.detectFaces(inFilePath: filePath) }
    }

    func searchContacts(query: String) async -> [String] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= 2 else { return [] }

        let status = CNContactStore.authorizationStatus(for: .contacts)
        let store = CNContactStore()

        if status == .notDetermined {
            let granted = (try? await store.requestAccess(for: .contacts)) ?? false
            if !granted { return [] }
        } else if status != .authorized {
            return []
        }

        return await Task.detached(priority: .userInitiated) { () -> [String] in
            let localStore = CNContactStore()
            let keys: [CNKeyDescriptor] = [
                CNContactGivenNameKey as CNKeyDescriptor,
                CNContactFamilyNameKey as CNKeyDescriptor,
                CNContactNicknameKey as CNKeyDescriptor,
                CNContactOrganizationNameKey as CNKeyDescriptor,
                CNContactRelationsKey as CNKeyDescriptor,
            ]
            let needle = trimmed.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: .current)
            let request = CNContactFetchRequest(keysToFetch: keys)
            var seen = Set<String>()
            var names: [String] = []

            let appendUnique: (String) -> Void = { value in
                let clean = value.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !clean.isEmpty else { return }
                if seen.insert(clean.lowercased()).inserted {
                    names.append(clean)
                }
            }

            try? localStore.enumerateContacts(with: request) { contact, stop in
                let full = [contact.givenName, contact.familyName]
                    .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                    .filter { !$0.isEmpty }
                    .joined(separator: " ")
                let nick = contact.nickname.trimmingCharacters(in: .whitespacesAndNewlines)
                let org = contact.organizationName.trimmingCharacters(in: .whitespacesAndNewlines)
                let relationStrings = contact.contactRelations.map { rel in
                    let lbl = CNLabeledValue<NSString>.localizedString(forLabel: rel.label ?? "")
                    return "\(lbl) \(rel.value.name)"
                }

                let searchable = ([full, nick, org] + relationStrings)
                    .joined(separator: " ")
                    .folding(options: [.caseInsensitive, .diacriticInsensitive], locale: .current)

                guard searchable.contains(needle) else { return }

                if !full.isEmpty {
                    appendUnique(full)
                }
                if !nick.isEmpty, nick.caseInsensitiveCompare(full) != .orderedSame {
                    appendUnique(nick)
                }
                if full.isEmpty && nick.isEmpty && !org.isEmpty {
                    appendUnique(org)
                }

                if names.count >= 12 {
                    stop.pointee = true
                }
            }
            return names
        }.value
    }

    func createContact(_ payload: CreateContactPayloadDTO) async -> CreateContactResultDTO {
        await AppleContactsService.createContact(payload, language: language)
    }

    func rotateMediaLossless(
        filePaths: [String],
        degreesClockwise: Int,
        undoGroupID: String?
    ) async -> ApplyMetadataBatchResultDTO {
        let paths = filePaths.filter { !$0.isEmpty }
        let group = undoGroupID ?? UUID().uuidString
        return await editPhotos(count: paths.count) { core in
            try core.rotatePhotos(paths, degreesClockwise: degreesClockwise, undoGroup: group)
        }
    }

    func splitFlatbedScan(filePath: String) async throws -> SplitFlatbedScanResultDTO {
        try await BlockingWork.run {
            try ScanRestorationEngine.splitFlatbedScan(filePath: filePath)
        }
    }

    func previewPhotoRestoration(filePath: String, strength: Double) async throws -> PhotoRestorationPreviewDTO {
        try await Task.detached(priority: .userInitiated) {
            try ScanRestorationEngine.previewRestoration(filePath: filePath, strength: strength)
        }.value
    }

    func saveRestoredPhotoCopy(filePath: String, strength: Double) async throws -> SaveRestoredCopyResultDTO {
        return try await Task.detached(priority: .userInitiated) {
            try ScanRestorationEngine.saveRestoredCopy(filePath: filePath, strength: strength)
        }.value
    }

    func exportSouvenirBookPdf(_ payload: SouvenirBookPayloadDTO) async throws -> SouvenirBookResultDTO {
        let destURL: URL
        if let explicit = payload.outputPath, !explicit.isEmpty {
            destURL = URL(fileURLWithPath: explicit)
        } else {
            let panel = NSSavePanel()
            panel.allowedContentTypes = [.pdf]
            let safeName = payload.title
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .replacingOccurrences(of: "/", with: "-")
            panel.nameFieldStringValue = "\(safeName.isEmpty ? "Album-Verso" : safeName).pdf"
            panel.canCreateDirectories = true
            panel.prompt = language == "en" ? "Export PDF" : "Exporter PDF"
            guard await panel.ask(), let picked = panel.url else {
                return SouvenirBookResultDTO(
                    outputPath: nil,
                    pageCount: 0,
                    photoCount: 0,
                    cancelled: true
                )
            }
            destURL = picked
        }

        return try await Task.detached(priority: .userInitiated) {
            try SouvenirBookExporter.exportPDF(payload: payload, destinationURL: destURL)
        }.value
    }

    func exportArchivalInventory(
        ruleID: String?,
        relativeSubfolderPath: String?,
        outputDirectory: String?
    ) async throws -> ArchivalInventoryResultDTO {
        let destDirURL: URL
        if let explicit = outputDirectory, !explicit.isEmpty {
            destDirURL = URL(fileURLWithPath: explicit, isDirectory: true)
        } else {
            let panel = NSOpenPanel()
            panel.canChooseFiles = false
            panel.canChooseDirectories = true
            panel.canCreateDirectories = true
            panel.allowsMultipleSelection = false
            panel.prompt = language == "en" ? "Export Inventory" : "Exporter l'inventaire"
            guard await panel.ask(), let picked = panel.url else {
                return ArchivalInventoryResultDTO(
                    csvPath: nil,
                    jsonPath: nil,
                    photoCount: 0,
                    cancelled: true
                )
            }
            destDirURL = picked
        }

        let targetRules: [WatchedFolders.Folder]
        if ruleID?.isEmpty == false {
            targetRules = folders.state.folders.filter { $0.id == ruleID }
        } else {
            targetRules = folders.state.folders
        }
        let relClean = relativeSubfolderPath?.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        let reader = MetadataReader(core: core)

        return try await Task.detached(priority: .userInitiated) {
            var allCandidates: [(path: String, relativeFolder: String)] = []
            var seen = Set<String>()

            for rule in targetRules {
                let rootURL = rule.url
                let targetURL: URL
                if let rel = relClean, !rel.isEmpty {
                    targetURL = rootURL.appendingPathComponent(rel, isDirectory: true)
                } else {
                    targetURL = rootURL
                }
                let found = MediaFiles.recursive(under: targetURL, rootPath: rootURL.path)
                for item in found {
                    if seen.insert(item.path).inserted {
                        allCandidates.append(item)
                    }
                }
            }

            let items = MediaFiles.sorted(await reader.read(allCandidates, maxConcurrency: 6))
            return try ArchivalInventoryExporter.export(items: items, toDirectory: destDirURL)
        }.value
    }

    @MainActor
    func exportPhotosNormalized(_ request: PhotoExportRequestDTO) async -> PhotoExportResultDTO {
        let cleanPaths = request.filePaths.filter { !$0.isEmpty }
        guard !cleanPaths.isEmpty else {
            return PhotoExportResultDTO(
                exportedCount: 0,
                failedCount: 0,
                destinationDirectory: nil,
                firstError: nil
            )
        }

        let targetDirURL: URL
        if let explicitDir = request.destinationDirectory?.trimmingCharacters(in: .whitespacesAndNewlines),
           !explicitDir.isEmpty {
            targetDirURL = URL(fileURLWithPath: explicitDir, isDirectory: true).standardizedFileURL
        } else {
            let panel = NSOpenPanel()
            panel.canChooseFiles = false
            panel.canChooseDirectories = true
            panel.canCreateDirectories = true
            panel.allowsMultipleSelection = false
            panel.prompt = language == "en" ? "Export Here" : "Exporter ici"
            panel.message = language == "en"
                ? "Choose a destination folder for exported share-ready photos (master originals stay untouched)."
                : "Choisis le dossier où exporter les copies prêtes à partager (tes fichiers maîtres restent intacts)."
            guard await panel.ask(), let chosen = panel.url else {
                return PhotoExportResultDTO(
                    exportedCount: 0,
                    failedCount: 0,
                    destinationDirectory: nil,
                    firstError: nil
                )
            }
            targetDirURL = chosen.standardizedFileURL
        }

        let fmt = request.format
        let maxDim = request.maxDimensionPx
        let alignDates = request.alignFilesystemDates

        return await Task.detached(priority: .userInitiated) {
            PhotoExportEngine.exportBatch(
                filePaths: cleanPaths,
                toDirectory: targetDirURL,
                format: fmt,
                maxDimensionPx: maxDim,
                alignFilesystemDates: alignDates
            )
        }.value
    }

    /// Adds the approved faces to the ones already stored in each photo.
    func approveFaceSuggestions(_ payload: ApproveFaceSuggestionsPayloadDTO) async -> ApplyMetadataBatchResultDTO {
        let approvals = Dictionary(grouping: payload.approvals, by: \.filePath)
        let edits = approvals.map { path, items in
            SharedCore.MetadataEdit(
                path: path,
                patch: MediaMetadataPatch(addedFaceRegions: items.map(\.faceRegion))
            )
        }
        let group = payload.undoGroupID ?? UUID().uuidString
        return await editPhotos(count: edits.count) { core in
            try core.applyMetadata(edits, undoGroup: group)
        }
    }
}