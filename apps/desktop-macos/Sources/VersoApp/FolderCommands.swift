import AppKit
import VersoSystem

/// What a person does with a watched folder, one of its subfolders or an album.
extension MainWindowController {
    private struct RuleRequest: Encodable, Sendable {
        let ruleID: String
    }

    private struct AlbumRequest: Encodable, Sendable {
        let albumID: String
        var name: String?
    }

    func run(_ action: FolderAction, on item: SidebarFolder) {
        switch action {
        case .scan: Task { await scan(item) }
        case .trimSpaces: Task { await tidy([.trimSpaces], in: .init(ruleID: item.ruleID), named: item.name) }
        case .capitalizeFolders: Task { await tidy([.capitalizeFolders], in: .init(ruleID: item.ruleID), named: item.name) }
        case .numberExisting: Task { await tidy([.numberExisting], in: .init(ruleID: item.ruleID), named: item.name) }
        case .copyPath:
            NSPasteboard.general.replace(with: item.path ?? "")
            show(model.text.pathCopied)
        case .reveal: daemon.revealInFinder(path: item.path ?? "")
        case .numberNew:
            struct Numbering: Encodable, Sendable {
                let ruleID: String
                let isEnabled: Bool
            }
            let numbering = Numbering(ruleID: item.ruleID, isEnabled: !item.numbersNewPhotos)
            Task { await change("updateRule", numbering) }
        case .remove: Task { await stopWatching(item) }
        case .renameAlbum: model.renamedAlbumID = item.id
        case .removeAlbum: Task { await removeAlbum(item) }
        }
    }

    /// Looks for new files. The ones that wait for a subfolder have their own line in the overview.
    func scan(_ folder: SidebarFolder) async {
        let before = library
        guard let after = await change("scanRuleNow", RuleRequest(ruleID: folder.ruleID)) else { return }
        let count = after.renamedCount(since: before)
        show(count > 0 ? model.text.renamedFiles(count) : model.text.scanned)
    }

    /// The photos at the top of the folder go to its subfolders.
    func sortInbox(of folder: SidebarFolder) async {
        do {
            guard let inbox = try await InboxModel.open(folder.ruleID, daemon: daemon) else {
                return show(model.text.scanned)
            }
            present { [model] close in
                InboxSheet(model: inbox, folder: folder.name, text: model.text, done: { [weak self] in
                    self?.show(model.text.movedFiles($0), canUndo: true)
                }, close: close)
            }
        } catch {
            showFailure(error)
        }
    }

    func tidy(_ tasks: [FolderTidy.Task], in place: FolderTidy.Place, named name: String) async {
        do {
            let tidy = try await FolderTidy.find(tasks, in: place, folders: daemon.folders)
            guard !tidy.isEmpty else { return show(model.text.alreadyTidy) }
            present { [model] close in
                TidySheet(tidy: tidy, folder: name, text: model.text, run: { [weak self] choice in
                    guard let self else { return true }
                    do {
                        show(model.text.renamedFiles(try await tidy.run(choice, daemon: daemon)), canUndo: true)
                        return true
                    } catch {
                        showFailure(error)
                        return false
                    }
                }, close: close)
            }
        } catch {
            showFailure(error)
        }
    }

    func run(_ task: SubfolderTask, on subfolder: String) {
        guard let rule = model.selectedRule else { return }
        let place = FolderTidy.Place(ruleID: rule.ruleID, relativeSubfolderPath: subfolder.isEmpty ? nil : subfolder)
        let name = subfolder.isEmpty ? rule.name : subfolder
        switch task {
        case .trimSpaces: Task { await tidy([.trimSpaces], in: place, named: name) }
        case .numberExisting: Task { await tidy([.numberExisting], in: place, named: name) }
        case .organizeSeries:
            guard let found = organize.folder?.discoveredSubfolders.first(where: { $0.id == subfolder }) else { return }
            let series = SeriesModel(subfolder: found, ruleID: rule.ruleID, daemon: daemon)
            present { [model] close in
                SeriesSheet(model: series, text: model.text, done: { [weak self] in
                    self?.show(model.text.renamedFiles($0), canUndo: true)
                }, close: close)
            }
        }
    }

    private func stopWatching(_ folder: SidebarFolder) async {
        guard await change("removeRule", RuleRequest(ruleID: folder.ruleID)) != nil else { return }
        show(model.text.folderRemoved(folder.name), canUndo: true)
    }

    private func removeAlbum(_ album: SidebarFolder) async {
        guard await change("removeAlbum", AlbumRequest(albumID: album.ruleID)) != nil else { return }
        show(model.text.albumRemoved(album.name), canUndo: true)
    }

    /// The name that the person wrote in the sidebar, or nothing when they gave up.
    func nameAlbum(_ album: SidebarFolder, _ name: String?) {
        guard model.renamedAlbumID == album.id else { return }
        model.renamedAlbumID = nil
        let name = name?.trimmingCharacters(in: .whitespaces) ?? ""
        guard !name.isEmpty, name != album.name else { return }
        Task { await change("renameAlbum", AlbumRequest(albumID: album.ruleID, name: name)) }
    }

    // MARK: - New folders

    func addFolder() {
        Task {
            guard let id = await daemon.pickAndAddFolder() else { return }
            showWindow()
            await openNewFolder(id)
        }
    }

    func addFolders(_ urls: [URL]) {
        Task {
            if let id = await daemon.addFolders(urls) { await openNewFolder(id) }
        }
    }

    /// The person comes to see photos: they are what opens first.
    private func openNewFolder(_ id: String) async {
        await readLibrary()
        guard library?.folder(id) != nil else { return }
        selectFolder(id)
        selectTab(.studio)
    }

    var canCreateSubfolder: Bool { model.selectedRule != nil && browser.canMovePhotos }

    func askForSubfolder() {
        guard canCreateSubfolder, let folder = model.selectedRule else { return }
        organize.open(folder.ruleID, model.openSubfolder)
        let text = model.text
        ask(NameQuestion(
            title: text.newSubfolderTitle(in: folder.name), label: text.subfolderName, confirm: text.createHere
        )) { [organize] in organize.createSubfolder($0) }
    }
}
