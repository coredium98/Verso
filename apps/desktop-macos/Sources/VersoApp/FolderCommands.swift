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
        case .togglePause:
            struct Pause: Encodable, Sendable {
                let ruleID: String
                let isEnabled: Bool
            }
            let pause = Pause(ruleID: item.ruleID, isEnabled: item.isPaused)
            Task { await change("updateRule", pause) }
        case .remove: Task { await stopWatching(item) }
        case .renameAlbum: renameAlbum(item)
        case .removeAlbum: Task { await removeAlbum(item) }
        }
    }

    /// Looks for new files, then asks where the ones at the top of the folder go.
    func scan(_ folder: SidebarFolder) async {
        let before = library
        guard let after = await change("scanRuleNow", RuleRequest(ruleID: folder.ruleID)) else { return }
        let count = after.renamedCount(since: before)
        let rule = after.folder(folder.ruleID)
        if rule?.targetMode == .subfolders, rule?.rootInboxCount ?? 0 > 0 {
            await sortInbox(of: folder)
        } else {
            show(count > 0 ? model.text.renamedFiles(count) : model.text.scanned)
        }
    }

    /// The photos at the top of the folder go to its subfolders.
    func sortInbox(of folder: SidebarFolder) async {
        do {
            guard let inbox = try await InboxModel.open(folder.ruleID, daemon: daemon) else {
                return show(model.text.scanned)
            }
            present { [model] close in
                InboxSheet(model: inbox, folder: folder.name, text: model.text, done: { [weak self] in
                    self?.show(model.text.movedFiles($0))
                }, close: close)
            }
        } catch {
            showFailure(error)
        }
    }

    /// `isOffered` is for a folder that was just added: nothing is said when its names are in order.
    func tidy(_ tasks: [FolderTidy.Task], in place: FolderTidy.Place, named name: String, isOffered: Bool = false) async {
        do {
            let tidy = try await FolderTidy.find(tasks, in: place, isOffered: isOffered, folders: daemon.folders)
            guard !tidy.isEmpty else {
                if !isOffered { show(model.text.alreadyTidy) }
                return
            }
            present { [model] close in
                TidySheet(tidy: tidy, folder: name, text: model.text, run: { [weak self] choice in
                    guard let self else { return }
                    do {
                        show(model.text.renamedFiles(try await tidy.run(choice, daemon: daemon)))
                    } catch {
                        showFailure(error)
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
                    self?.show(model.text.renamedFiles($0))
                }, close: close)
            }
        }
    }

    private func stopWatching(_ folder: SidebarFolder) async {
        guard let window else { return }
        let text = model.text
        guard await NSAlert.confirm(
            text.stopWatchingQuestion(folder.name), note: text.stopWatchingNote, button: text.stopWatching,
            isDestructive: true, text: text, on: window
        ) else { return }
        await change("removeRule", RuleRequest(ruleID: folder.ruleID))
    }

    private func renameAlbum(_ album: SidebarFolder) {
        let text = model.text
        ask(NameQuestion(
            title: text.renameAlbumTitle, label: text.albumName, name: album.name, confirm: text.rename
        )) { [weak self] name in
            Task { await self?.change("renameAlbum", AlbumRequest(albumID: album.ruleID, name: name)) }
        }
    }

    private func removeAlbum(_ album: SidebarFolder) async {
        guard let window else { return }
        let text = model.text
        guard await NSAlert.confirm(
            text.removeAlbumQuestion(album.name), note: text.removeAlbumNote, button: text.removeAlbum,
            isDestructive: true, text: text, on: window
        ) else { return }
        await change("removeAlbum", AlbumRequest(albumID: album.ruleID))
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

    /// Shows the folder, and proposes once to put its names in order.
    private func openNewFolder(_ id: String) async {
        await readLibrary()
        guard let folder = library?.folder(id) else { return }
        selectFolder(id)
        let tasks = FolderTidy.Task.allCases.filter { $0 != .capitalizeFolders || folder.targetMode == .subfolders }
        await tidy(tasks, in: .init(ruleID: id), named: folder.folderName, isOffered: true)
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
