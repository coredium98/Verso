import AppKit
import VersoMetadata
import VersoSystem

/// What a person does with the chosen photos.
extension MainWindowController {
    private struct AlbumPhotos: Encodable, Sendable {
        let albumID: String
        let filePaths: [String]
    }

    private struct NewAlbum: Encodable, Sendable {
        let name: String
        let filePaths: [String]
    }

    private struct Move: Encodable, Sendable {
        let ruleID: String
        let filePaths: [String]
        let relativePath: String
    }

    private struct NewSubfolder: Encodable, Sendable {
        let ruleID: String
        let folderName: String
    }

    private struct NewPhotoName: Encodable, Sendable {
        let filePath: String
        let name: String
    }

    func run(_ action: PhotoAction, whileTyping: Bool = false) {
        guard canRun(action, whileTyping: whileTyping), let photo = browser.selectedPhotos.first else { return }
        let paths = browser.selectedPhotos.map(\.filePath)
        switch action {
        case .open: browser.enlarge(!browser.isLarge)
        case .editElsewhere: editElsewhere()
        case .toggleFavorite: inspector.toggleFavorite()
        case .rotateLeft: inspector.rotate(degreesClockwise: 270)
        case .rotateRight: inspector.rotate(degreesClockwise: 90)
        case .splitScan: inspector.splitScan()
        case .quickLook: content?.photos.quickLook()
        case .reveal: NSWorkspace.shared.activateFileViewerSelecting(paths.map { URL(fileURLWithPath: $0) })
        case .addToAlbum: chooseAlbum(for: paths)
        case .removeFromAlbum: Task { await takeOut(paths) }
        case .sendToApplePhotos: askAppleAlbum(for: paths)
        case .askFamily: askFamily(about: kept(browser.selectedPhotos) { $0.mediaKind == .photo }.map(\.filePath))
        case .export: export(browser.selectedPhotos)
        case .print: printPhotos(kept(browser.selectedPhotos, where: \.isLocalPhoto))
        case .rename: rename(photo)
        case .move: chooseFolder(for: paths)
        case .crop: crop(photo)
        case .tagFaces: nameFaces(from: nil)
        case .changePerson: correctPerson()
        case .restoreColors: restoreColors(of: photo)
        case .trash: Task { await trash(paths) }
        }
    }

    /// A button of the toolbar or of the panel: it also works while a person types.
    func press(_ action: PhotoAction) {
        // As in Photos, the Option key turns the other way.
        let turnsRight = action == .rotateLeft && NSEvent.modifierFlags.contains(.option)
        run(turnsRight ? .rotateRight : action, whileTyping: true)
    }

    func canPress(_ action: PhotoAction) -> Bool {
        !inspector.editor.isBusy && canRun(action, whileTyping: true)
    }

    /// With the name of the app, as soon as Verso knows it.
    var editTitle: String {
        daemon.photoApps.editor.map { model.text.editInApp($0.name) } ?? model.text.editInAnotherApp
    }

    /// Without an app, the person chooses one.
    func openPhotos(with app: String?) {
        let paths = browser.selectedPhotos.map(\.filePath)
        guard !paths.isEmpty else { return }
        let text = model.text
        Task {
            let message = text.chooseApp(for: paths.map { URL(fileURLWithPath: $0) })
            var chosen = app
            if chosen == nil { chosen = await PhotoApps.choose(message, prompt: text.openWithChosenApp) }
            guard let chosen else { return }
            await open(paths, with: chosen)
            if app == nil { await daemon.photoApps.add(chosen) }
        }
    }

    /// Opens the chosen photos in the app that edits them. The first time, the person chooses it.
    private func editElsewhere() {
        let paths = kept(browser.selectedPhotos, where: \.isLocalPhoto).map(\.filePath)
        let text = model.text
        Task {
            var editor = daemon.photoApps.editor?.id
            if editor == nil, let chosen = await PhotoApps.choose(text.chooseEditor, prompt: text.choose) {
                await daemon.photoApps.add(chosen)
                await daemon.photoApps.edit(with: chosen)
                editor = chosen
            }
            if let editor { await open(paths, with: editor) }
        }
    }

    private func open(_ paths: [String], with app: String) async {
        do { try await PhotoApps.open(paths, with: app) } catch { showFailure(error) }
    }

    /// An app that came since the last time can edit photos. Verso says it once.
    func lookForNewApps() {
        Task {
            let apps = daemon.photoApps
            guard let new = await apps.read(looksForNew: true), window != nil else { return }
            guard apps.editor?.id != new.id else { return show(model.text.newEditor(new.name)) }
            show(model.text.newPhotoApp(new.name), action: NoticeAction(title: model.text.useApp(new.name)) {
                [weak self] in
                Task {
                    await apps.edit(with: new.id)
                    guard let self else { return }
                    self.show(self.model.text.newEditor(new.name))
                }
            })
        }
    }

    /// The chosen files that an action can use. The window says how many it leaves out.
    private func kept(_ photos: [MediaMetadataSummary], where isUsable: (MediaMetadataSummary) -> Bool) -> [MediaMetadataSummary] {
        let usable = photos.filter(isUsable)
        if let note = model.text.leftOut(photos.filter { !isUsable($0) }) { show(note) }
        return usable
    }

    // MARK: - Albums

    private func chooseAlbum(for paths: [String]) {
        let text = model.text
        let albums = (library?.albums ?? []).filter { !$0.isSmart }
        present { close in
            PickSheet(question: PickQuestion(
                title: text.addTitle(paths.count), prompt: text.albumPrompt,
                choices: albums.map { .init(id: $0.id, name: $0.name) }, symbol: .rectangleStack,
                confirm: text.add, createConfirm: text.createAlbum, create: text.newAlbum
            ), text: text, answer: { [weak self] answer in
                Task {
                    switch answer {
                    case let .existing(id):
                        await self?.add(paths, toAlbum: id)
                    case let .new(name):
                        guard await self?.change("createAlbum", NewAlbum(name: name, filePaths: paths)) != nil else { return }
                        self?.show(text.addedNotice(paths.count, name))
                    }
                }
            }, close: close)
        }
    }

    /// The new album opens, with its name ready to be changed.
    func makeAlbum(withSelection: Bool) {
        let paths = withSelection ? browser.selectedPhotos.map(\.filePath) : []
        let known = Set(library?.albums.map(\.id) ?? [])
        Task {
            let album = NewAlbum(name: model.text.untitledAlbum, filePaths: paths)
            guard let after = await change("createAlbum", album),
                  let made = after.albums.first(where: { !known.contains($0.id) }) else { return }
            await readLibrary()
            if !paths.isEmpty { show(model.text.addedNotice(paths.count, made.name), canUndo: true) }
            if split?.splitViewItems.first?.isCollapsed == true { toggleSidebar() }
            if !withSelection { selectFolder(made.id) }
            model.renamedAlbumID = made.id
        }
    }

    /// An album that looks for its photos needs to know for what.
    func makeSmartAlbum() {
        if model.screen != .photos { selectTab(.studio) }
        guard browser.search.isActive else {
            find()
            return show(model.text.searchFirst)
        }
        content?.photos.askSearchName()
    }

    func addSelection(toAlbum id: String) {
        let paths = browser.selectedPhotos.map(\.filePath)
        guard !paths.isEmpty else { return }
        Task { await add(paths, toAlbum: id) }
    }

    /// The list of macOS, beside the photos.
    func sharePhotos() {
        guard let view = content?.photos.photosView else { return }
        let files = browser.selectedPhotos.map { URL(fileURLWithPath: $0.filePath) }
        let frame = browser.selection.count == 1 ? content?.photos.frame(of: browser.selectedPhotos[0].filePath, in: view) : nil
        let place = frame ?? NSRect(x: view.visibleRect.midX, y: view.visibleRect.midY, width: 1, height: 1)
        NSSharingServicePicker(items: files).show(relativeTo: place, of: view, preferredEdge: .minY)
    }

    private func add(_ paths: [String], toAlbum id: String) async {
        let before = library?.albums.first { $0.id == id }?.photoCount ?? 0
        guard let after = await change("addPhotosToAlbum", AlbumPhotos(albumID: id, filePaths: paths)),
              let album = after.albums.first(where: { $0.id == id }) else { return }
        // Nothing changed: an undo would revert an older action.
        let added = (album.photoCount ?? 0) - before
        if added > 0 { show(model.text.addedNotice(added, album.name), canUndo: true) } else {
            show(model.text.alreadyIn(album.name))
        }
    }

    private func takeOut(_ paths: [String]) async {
        guard let album = model.openItem else { return }
        guard await change("removePhotosFromAlbum", AlbumPhotos(albumID: album.ruleID, filePaths: paths)) != nil else { return }
        show(model.text.takenOutNotice(paths.count), canUndo: true)
    }

    // MARK: - Files

    private func chooseFolder(for paths: [String]) {
        guard let rule = library?.folder(model.selectedRule?.ruleID) else { return }
        let text = model.text
        let places = Set(paths.map { ($0 as NSString).deletingLastPathComponent })
        let folders = rule.discoveredSubfolders.map(\.relativePath).filter { places != ["\(rule.folderPath)/\($0)"] }
        present { close in
            PickSheet(question: PickQuestion(
                title: text.moveTitle(paths.count), prompt: text.folderPrompt,
                choices: folders.map { .init(id: $0, name: $0) }, symbol: .folder,
                confirm: text.move, createConfirm: text.createAndMove, create: text.newFolder, refuses: ["/", "\\"]
            ), text: text, answer: { [weak self] answer in
                Task {
                    switch answer {
                    case let .existing(folder): await self?.move(paths, to: folder, in: rule.id)
                    case let .new(name): await self?.move(paths, toNew: name, in: rule)
                    }
                }
            }, close: close)
        }
    }

    private func move(_ paths: [String], toNew name: String, in rule: WatchedLibrary.Folder) async {
        let known = Set(rule.discoveredSubfolders.map(\.relativePath))
        let after = await change("createSubfolder", NewSubfolder(ruleID: rule.id, folderName: name))
        // The core can correct the name.
        let made = after?.folder(rule.id)?.discoveredSubfolders.first { !known.contains($0.relativePath) }
        if let made { await move(paths, to: made.relativePath, in: rule.id) }
    }

    private func move(_ paths: [String], to folder: String, in ruleID: String) async {
        let move = Move(ruleID: ruleID, filePaths: paths, relativePath: folder)
        guard let after = await change("movePhotos", move) else { return }
        guard let rule = after.folder(ruleID) else { return }
        let (target, name) = folder.isEmpty ? (rule.folderPath, rule.folderName) : ("\(rule.folderPath)/\(folder)", folder)
        let moved = paths.filter { ($0 as NSString).deletingLastPathComponent != target }
        if moved.isEmpty { show(model.text.alreadyIn(name)) } else {
            show(model.text.movedNotice(moved.count, name), canUndo: true)
        }
    }

    /// Photos that a person drops on a row of the sidebar.
    func dropPhotos(_ urls: [URL], on item: SidebarFolder) -> Bool {
        let paths = urls.map(\.path)
        guard !paths.isEmpty, item.isSmart != true else { return false }
        if item.isSmart == false {
            // An album only holds photos of the watched folders.
            let watched = daemon.folders.state.folders.map { $0.path + "/" }
            let known = paths.filter { path in watched.contains { path.hasPrefix($0) } }
            guard !known.isEmpty else { return false }
            Task { await add(known, toAlbum: item.ruleID) }
            return true
        }
        // A photo stays in its watched folder, where Command-Z can bring it back.
        guard let folder = daemon.folders.folder(item.ruleID), folder.targetMode == .subfolders,
              paths.allSatisfy({ $0.hasPrefix(folder.path + "/") }) else { return false }
        Task { await move(paths, to: item.relativePath ?? "", in: item.ruleID) }
        return true
    }

    private func rename(_ photo: MediaMetadataSummary) {
        let text = model.text
        ask(NameQuestion(
            title: text.renameTitle(photo.filename), label: text.newName,
            name: (photo.filename as NSString).deletingPathExtension, confirm: text.rename
        )) { [weak self] in self?.rename(photo, to: $0) }
    }

    func rename(_ photo: MediaMetadataSummary, to name: String) {
        Task {
            let before = library
            let after = await change("renamePhoto", NewPhotoName(filePath: photo.filePath, name: name))
            guard let after, after.renamedCount(since: before) > 0, let renamed = after.recentActivity.first else { return }
            // The person may already be at another photo.
            if browser.selection.isSubset(of: [photo.filePath, renamed.destinationPath]) {
                browser.selectWhenListed([renamed.destinationPath])
            }
            show(model.text.photoRenamed, canUndo: true)
        }
    }

    /// The next photo is then chosen, so that several can go one after the other.
    func trash(_ paths: [String]) async {
        let shown = browser.shownPaths
        let gone = Set(paths)
        let last = shown.lastIndex(where: gone.contains) ?? 0
        let next = shown[last...].first { !gone.contains($0) } ?? shown[..<last].last { !gone.contains($0) }
        guard await change("trashPhotos", ["filePaths": paths]) != nil else { return }
        if let next { browser.selectWhenListed([next]) }
        show(model.text.trashedNotice(paths.count), canUndo: true)
    }

    /// One photo of each group stays, with what the others said. One undo brings everything back.
    func merge(_ groups: [CopiesToMerge]) async -> Bool {
        guard await change("mergeDuplicates", ["groups": groups]) != nil else { return false }
        show(model.text.mergedNotice(groups.map(\.leave.count).reduce(0, +)), canUndo: true)
        return true
    }

    // MARK: - Paper

    private func printPhotos(_ photos: [MediaMetadataSummary]) {
        guard let window else { return }
        PhotoPrinting.operation(for: photos, text: model.text)
            .runModal(for: window, delegate: nil, didRun: nil, contextInfo: nil)
    }

    // MARK: - Copies

    private func export(_ photos: [MediaMetadataSummary]) {
        let text = model.text
        let isUsable = { (photo: MediaMetadataSummary) in photo.mediaKind == .photo && !photo.isCloudEvicted }
        let paths = photos.filter(isUsable).map(\.filePath)
        let leftOut = text.leftOut(photos.filter { !isUsable($0) })
        present { [daemon] close in
            ExportSheet(paths: paths, leftOut: leftOut, exports: daemon.exports, text: text, done: { [weak self] result, _ in
                if result.exportedCount > 0 {
                    let folder = URL(fileURLWithPath: result.destinationDirectory).lastPathComponent
                    self?.show(text.exported(result.exportedCount, folder))
                }
                if result.failedCount > 0 { self?.showError(text.notExported(result.failedCount, result.firstFailure)) }
            }, close: close)
        }
    }

    private func crop(_ photo: MediaMetadataSummary) {
        let crop = CropModel(photo: photo, photos: daemon.photos)
        present { [model] close in
            CropSheet(model: crop, text: model.text, done: { [weak self] in self?.showCopy($0) }, close: close)
        }
    }

    private func restoreColors(of photo: MediaMetadataSummary) {
        present { [model, daemon] close in
            RestoreColorsSheet(
                photo: photo, photos: daemon.photos, text: model.text,
                done: { [weak self] in self?.showCopy($0) }, close: close
            )
        }
    }

    private func showCopy(_ path: String) {
        browser.selectWhenListed([path])
        show(model.text.copySaved(URL(fileURLWithPath: path).lastPathComponent))
    }

    private func askAppleAlbum(for paths: [String]) {
        let text = model.text
        ask(NameQuestion(
            title: text.applePhotosTitle(paths.count), label: text.applePhotosAlbum, note: text.applePhotosNote,
            isOptional: true, confirm: text.send
        )) { [weak self] album in
            Task { await self?.send(paths, toAppleAlbum: album.isEmpty ? nil : album) }
        }
    }

    private func send(_ paths: [String], toAppleAlbum album: String?) async {
        let text = model.text
        show(text.sending(paths.count))
        do {
            let sent = try await daemon.applePhotos.send(paths, toAlbum: album)
            if sent.addedCount + sent.updatedCount > 0 {
                show(text.sent(added: sent.addedCount, updated: sent.updatedCount))
            }
            if sent.failedCount > 0 { showError(text.notSent(sent.failedCount, sent.firstError ?? "")) }
        } catch {
            showFailure(error)
        }
    }

    // MARK: - People

    /// Starts with this face, or with the first one that has no name.
    func nameFaces(from face: FaceRegion?) {
        guard let photo = browser.selectedPhotos.first else { return }
        let faces = FacesModel(photo: photo, faces: inspector.portraits, selection: face?.id, daemon: daemon)
        let names = NameSearch(exports: daemon.exports) { [weak self] in self?.browser.people ?? [] }
        present { [model, inspector] close in
            FacesSheet(model: faces, names: names, text: model.text, save: { faces in
                await inspector.editor.save(MediaMetadataPatch(faceRegions: faces), in: [photo.filePath]) {
                    $0.savedNotice($1)
                }.isComplete
            }, close: close)
        }
    }

    /// For the chosen photos, or for all the ones of the open person.
    func correctPerson() {
        guard let wrong = model.openPerson else { return }
        let chosen = browser.selectedPhotos.map(\.filePath)
        let paths = chosen.isEmpty ? browser.shownPaths : chosen
        guard !paths.isEmpty else { return }
        let names = NameSearch(exports: daemon.exports) { [weak self] in self?.browser.people.filter { $0 != wrong } ?? [] }
        present { [weak self, model] close in
            PersonSheet(wrongName: wrong, photoCount: paths.count, names: names, text: model.text, answer: { name in
                Task { await self?.changePerson(wrong, to: name, in: paths) }
            }, close: close)
        }
    }

    /// An empty name takes the wrong one away.
    func changePerson(_ wrong: String, to name: String, in paths: [String]) async {
        let isEverywhere = paths.count == browser.shownPaths.count
        let patch = MediaMetadataPatch(personChange: PersonChange(from: wrong, to: name))
        let outcome = await inspector.editor.save(patch, in: paths) { $0.changedNameNotice(wrong, name, $1) }
        // Nobody is left here: the photos are on the page of the right person.
        guard isEverywhere, outcome.isComplete, model.openPerson == wrong else { return }
        correctedPerson = (wrong, name)
        name.isEmpty ? goBack() : open(.person(name))
    }

    /// The years and the contact of the open person.
    func makePersonYears(_ name: String) -> PersonYears {
        PersonYears(name: name, daemon: daemon) { [weak self] in self?.showFailure($0) }
    }

    private func askFamily(about paths: [String]) {
        let text = model.text
        present { [daemon] close in
            FamilySheet(
                paths: paths, daemon: daemon, text: text,
                created: { [weak self] made in
                    self?.show(text.questionsReady(made.photoCount, skipped: made.skippedCount))
                    if let first = made.files.first { self?.daemon.revealInFinder(path: first) }
                },
                close: close
            )
        }
    }

    /// Needs no chosen photo: the answers say which ones they are about.
    func readAnswers() {
        present { [daemon, browser, model] close in
            ReceivedAnswersSheet(
                knownPeople: browser.people, daemon: daemon, text: model.text,
                review: { [weak self] in self?.review($0) }, close: close
            )
        }
    }

    private func review(_ answers: FamilyAnswers) {
        let review = AnswersModel(answers: answers, daemon: daemon)
        present { [model, inspector] close in
            AnswersSheet(model: review, editor: inspector.editor, text: model.text, close: close)
        }
    }
}
