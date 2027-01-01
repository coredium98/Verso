import SwiftUI

/// What the Organization screen asks from its window.
struct OrganizeActions {
    /// The photos of a subfolder that have no number.
    let open: (FolderPart) -> Void
    let showPhotos: (_ subfolder: String) -> Void
    let reveal: (String) -> Void
    let copy: (String) -> Void
    let quickLook: (String) -> Void
    /// The dialogs that are not native yet. Without a subfolder, they are about the folder itself.
    let run: (SubfolderTask, _ subfolder: String) -> Void
    let newSubfolder: @MainActor () -> Void
    let sortInbox: () -> Void
}

/// What a dialog does to the names of one subfolder.
enum SubfolderTask: String {
    case organizeSeries
    case trimSpaces
    case numberExisting
}

/// The subfolders of a folder, and the name that the photos of each one get.
struct OrganizeView: View {
    @Bindable var organize: OrganizeModel
    let browser: PhotoBrowser
    let model: WindowModel
    let actions: OrganizeActions
    let grantAccess: () -> Void
    @State private var order = [KeyPathComparator(\NamingRules.Subfolder.relativePath, comparator: .localizedStandard)]

    private var text: AppText { model.text }

    var body: some View {
        if browser.needsPermission {
            NoPhotos(browser: browser, model: model, grantAccess: grantAccess)
        } else if let folder = organize.folder {
            Group {
                if folder.namesSubfolders { subfolders } else { onlyFolder(folder) }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) { status }
        } else {
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    // MARK: - Subfolders

    private var subfolders: some View {
        let shown = organize.shown.sorted(using: order)
        return Table(shown, selection: $organize.selection, sortOrder: $order) {
            TableColumn(text.activeColumn) { subfolder in
                Toggle(text.activeHint(subfolder.relativePath), isOn: isActive(subfolder))
                    .labelsHidden()
                    .help(text.activeHint(subfolder.relativePath))
                    .frame(maxWidth: .infinity)
            }
            .width(min: 40, ideal: 40, max: 60)
            TableColumn(text.subfolderColumn, value: \.relativePath, comparator: .localizedStandard) { subfolder in
                Label(subfolder.relativePath, symbol: .folder).help(subfolder.relativePath)
            }
            .width(min: 120, ideal: 150)
            TableColumn(text.nameColumn, value: \.effectivePrefix, comparator: .localizedStandard) { subfolder in
                Text(subfolder.effectivePrefix)
                    .foregroundStyle(subfolder.own.customPrefix.isEmpty ? .secondary : .primary)
                    .help(subfolder.effectivePrefix)
            }
            .width(min: 90, ideal: 120)
            TableColumn(text.filesColumn, value: \.mediaFileCount) { subfolder in
                Text(subfolder.mediaFileCount, format: .number).monospacedDigit()
                    .frame(maxWidth: .infinity, alignment: .trailing)
            }
            .width(min: 50, ideal: 55, max: 90)
            TableColumn(text.unnumbered, value: \.unnumberedFileCount) { subfolder in
                UnnumberedCount(count: subfolder.unnumberedFileCount, text: text) {
                    actions.open(.unnumbered(subfolder.relativePath))
                }
            }
            .width(min: 70, ideal: 85, max: 130)
            TableColumn(text.nextColumn, value: \.nextSequencePreview, comparator: .localizedStandard) { subfolder in
                Text(subfolder.own.isPaused ? "—" : subfolder.nextSequencePreview).help(subfolder.nextSequencePreview)
            }
            .width(min: 90, ideal: 125)
        }
        .contextMenu(forSelectionType: NamingRules.Subfolder.ID.self) { chosen in
            if let subfolder = organize.all.first(where: { chosen.contains($0.id) }) {
                SubfolderMenu(subfolder: subfolder, organize: organize, text: text, actions: actions)
            } else {
                Button(text.newSubfolder, action: actions.newSubfolder)
            }
        } primaryAction: { chosen in
            if let first = chosen.first { actions.showPhotos(first) }
        }
        .alternatingRowBackgrounds(shown.isEmpty ? .disabled : .enabled)
        .overlay { if shown.isEmpty { empty } }
        .safeAreaInset(edge: .top, spacing: 0) { tools }
    }

    private func isActive(_ subfolder: NamingRules.Subfolder) -> Binding<Bool> {
        Binding { !subfolder.own.isPaused } set: { isOn in
            organize.change(subfolder.id) { $0.isPaused = !isOn }
        }
    }

    private var tools: some View {
        VStack(spacing: 0) {
            HStack {
                Picker(text.subfoldersShown, selection: $organize.filter) {
                    ForEach(OrganizeModel.Filter.allCases, id: \.self) { Text(text.title($0)) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .fixedSize()
                Spacer()
                Button(text.newSubfolder, symbol: .plus, action: actions.newSubfolder)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 7)
            if browser.inboxCount > 0 {
                Divider()
                HStack {
                    Text(text.inboxCount(browser.inboxCount))
                    Spacer()
                    Button(text.sortInbox, action: actions.sortInbox)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 7)
            }
            Divider()
        }
        .controlSize(.small)
        .background(.bar)
    }

    @ViewBuilder
    private var empty: some View {
        if organize.all.isEmpty {
            ContentUnavailableView {
                Label(text.noSubfolder, symbol: .folder)
            } description: {
                Text(text.noSubfolderNote)
            } actions: {
                Button(text.newSubfolder, action: actions.newSubfolder)
            }
        } else {
            ContentUnavailableView {
                Label(text.noResult, symbol: .magnifyingglass)
            } description: {
                Text(text.noMatchNote)
            } actions: {
                Button(text.showAllSubfolders) { (organize.search, organize.filter) = ("", .all) }
            }
        }
    }

    // MARK: - A folder without subfolders

    private func onlyFolder(_ folder: NamingRules.Folder) -> some View {
        Form {
            Section(folder.folderName) {
                NameField(
                    name: folder.effectiveDirectPrefix, isAutomatic: folder.customPrefix.isEmpty,
                    isFromPhotos: folder.isDirectPatternAutoDetected, text: text, save: organize.name
                )
                .id(folder.id)
                LabeledContent(text.nextName, value: folder.directNextSequencePreview)
                LabeledContent(text.filesColumn) { Text(folder.directFileCount, format: .number) }
                if folder.directUnnumberedCount > 0 {
                    LabeledContent(text.unnumbered) {
                        UnnumberedCount(count: folder.directUnnumberedCount, text: text) { actions.open(.unnumbered("")) }
                            .fixedSize()
                    }
                    Button(text.numberFiles(folder.directUnnumberedCount)) { actions.run(.numberExisting, "") }
                }
            }
        }
        .formStyle(.grouped)
    }

    // MARK: - Status

    private var status: some View {
        HStack(spacing: 12) {
            if organize.folder?.namesSubfolders == true {
                let (shown, all) = (organize.shown.count, organize.all.count)
                Text(shown == all ? text.subfolderCount(all) : text.subfolderCount(shown, of: all))
                    .monospacedDigit()
                    .foregroundStyle(.secondary)
                    .fixedSize()
            }
            Text(model.notice ?? "").lineLimit(1).truncationMode(.middle).frame(maxWidth: .infinity)
        }
        .font(.callout)
        .padding(.horizontal, 16)
        .frame(height: 28)
        .background(.bar)
        .overlay(alignment: .top) { Divider() }
    }
}

/// How many photos have no number. A click shows them.
private struct UnnumberedCount: View {
    let count: Int
    let text: AppText
    let open: () -> Void

    var body: some View {
        if count > 0 {
            Button(action: open) {
                HStack(spacing: 3) {
                    Text(count, format: .number).monospacedDigit()
                    Image(symbol: .chevronRight).imageScale(.small).foregroundStyle(.secondary)
                }
            }
            .buttonStyle(.borderless)
            .help(text.showUnnumbered)
            .accessibilityLabel("\(text.unnumbered) : \(count)")
            .accessibilityHint(text.showUnnumbered)
            .frame(maxWidth: .infinity, alignment: .trailing)
        }
    }
}

private struct SubfolderMenu: View {
    let subfolder: NamingRules.Subfolder
    let organize: OrganizeModel
    let text: AppText
    let actions: OrganizeActions

    var body: some View {
        let id = subfolder.id
        let path = organize.folder?.path(id) ?? ""
        Button(text.showPhotos) { actions.showPhotos(id) }
        Button(text.revealInFinder) { actions.reveal(path) }
        Button(text.copyPath) { actions.copy(path) }
        Divider()
        if subfolder.detectedSeries.count > 1 {
            Button(text.organizeSeries) { actions.run(.organizeSeries, id) }
        }
        Button(text.numberFiles) { actions.run(.numberExisting, id) }.disabled(subfolder.unnumberedFileCount == 0)
        Button(text.cleanSpaces) { actions.run(.trimSpaces, id) }
        Divider()
        Button(subfolder.own.isPaused ? text.resumeSubfolder : text.pauseSubfolder) {
            organize.change(id) { $0.isPaused.toggle() }
        }
        Button(text.resetSettings) { organize.reset(id) }.disabled(subfolder.own.isDefault)
        Divider()
        Button(text.newSubfolder, action: actions.newSubfolder)
    }
}

/// Asks for the name of a new subfolder.
struct NewSubfolderSheet: View {
    let folder: String
    let text: AppText
    let create: (String) -> Void
    let close: () -> Void
    @State private var name = ""

    private var typed: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        VStack(spacing: 0) {
            Form {
                Section(text.newSubfolderTitle(in: folder)) { TextField(text.subfolderName, text: $name) }
            }
            .formStyle(.grouped)
            HStack {
                Spacer()
                Button(text.cancel, role: .cancel, action: close).keyboardShortcut(.cancelAction)
                Button(text.createHere) {
                    create(typed)
                    close()
                }
                .keyboardShortcut(.defaultAction)
                .disabled(typed.isEmpty)
            }
            .padding([.horizontal, .bottom])
        }
        .frame(width: 400)
        .fixedSize(horizontal: false, vertical: true)
    }
}
