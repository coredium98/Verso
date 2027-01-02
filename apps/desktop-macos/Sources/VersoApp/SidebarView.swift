import SwiftUI
import VersoSystem

/// The watched folders with their subfolders, and the albums, as a sidebar of macOS.
struct SidebarView: View {
    let model: WindowModel
    let actions: SidebarActions

    var body: some View {
        List(selection: selection) {
            Section(title: model.isEmpty ? "" : model.text.folders) {
                ForEach(model.folders) { folder in
                    FolderRow(folder: folder, model: model, actions: actions)
                }
            }
            if !model.albums.isEmpty {
                Section(title: model.text.albums) {
                    ForEach(model.albums) { album in
                        SidebarLabel(
                            item: album,
                            symbol: album.isSmart == true ? .gearshape : .rectangleStack,
                            isRenaming: model.renamedAlbumID == album.id,
                            text: model.text,
                            actions: actions
                        )
                    }
                }
            }
        }
        .listStyle(.sidebar)
        .dropDestination(for: URL.self) { urls, _ in
            let folders = urls.filter(\.isFolder)
            guard !folders.isEmpty else { return false }
            actions.addFolders(folders)
            return true
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if !model.isEmpty { SidebarFooter(model: model, actions: actions) }
        }
    }

    private var selection: Binding<String?> {
        Binding {
            model.selectedFolderID
        } set: { id in
            if let id { actions.select(id) }
        }
    }
}

/// What the sidebar asks for. The window controller answers.
@MainActor
struct SidebarActions {
    let select: (String) -> Void
    let run: (FolderAction, SidebarFolder) -> Void
    let addFolder: () -> Void
    let addFolders: ([URL]) -> Void
    /// Photos dropped on an album join it. On a folder, they move there.
    let dropPhotos: ([URL], SidebarFolder) -> Bool
    let toggleWatching: () -> Void
    let toggleAnalysis: () -> Void
    let useBattery: () -> Void
    let showUpdate: () -> Void
    /// Nothing when the person gives up.
    let renameAlbum: (SidebarFolder, String?) -> Void
}

private struct FolderRow: View {
    let folder: SidebarFolder
    let model: WindowModel
    let actions: SidebarActions

    var body: some View {
        let label = SidebarLabel(item: folder, symbol: .folder, text: model.text, actions: actions)
        if folder.children.isEmpty {
            label
        } else {
            DisclosureGroup(isExpanded: isExpanded) {
                ForEach(folder.children) { child in
                    FolderRow(folder: child, model: model, actions: actions)
                }
            } label: {
                label
            }
        }
    }

    private var isExpanded: Binding<Bool> {
        Binding {
            model.expandedFolderIDs.contains(folder.id)
        } set: { isExpanded in
            if isExpanded {
                model.expandedFolderIDs.insert(folder.id)
            } else {
                model.expandedFolderIDs.remove(folder.id)
            }
        }
    }
}

private struct SidebarLabel: View {
    let item: SidebarFolder
    let symbol: Symbol
    var isRenaming = false
    let text: AppText
    let actions: SidebarActions

    var body: some View {
        label
            .textStyle(.body)
            .badge(item.photoCount == 0 ? nil : Text(item.photoCount.formatted(.number.locale(text.locale))))
            .help(item.relativePath ?? item.name)
            .tag(item.id)
            .dropDestination(for: URL.self) { urls, _ in
                let folders = urls.filter(\.isFolder)
                guard folders.isEmpty else {
                    actions.addFolders(folders)
                    return true
                }
                return actions.dropPhotos(urls, item)
            }
            .contextMenu {
                ForEach(item.actions) { action in
                    if action.isDestructive { Divider() }
                    Button(text.title(of: action, for: item), role: action.isDestructive ? .destructive : nil) {
                        actions.run(action, item)
                    }
                }
            }
    }

    @ViewBuilder private var label: some View {
        if isRenaming {
            Label {
                NameInPlace(label: text.albumName, current: item.name) { actions.renameAlbum(item, $0) }
            } icon: {
                Image(symbol: symbol)
            }
        } else {
            Label(item.name, symbol: symbol)
        }
    }
}

/// A name that is changed where it is. Return keeps the new one, and Escape the old one.
struct NameInPlace: View {
    let label: String
    let current: String
    /// Nothing when the person gives up.
    let finish: (String?) -> Void
    @State private var name = ""
    @State private var isFinished = false
    @FocusState private var isFocused: Bool

    var body: some View {
        TextField(label, text: $name)
            .labelsHidden()
            .focused($isFocused)
            .onAppear {
                name = current
                // Once the field is in the window: before, the keys go to another field.
                Task { isFocused = true }
            }
            .onSubmit { end(name) }
            .onExitCommand { end(nil) }
            .onChange(of: isFocused) { if !isFocused { end(name) } }
            // A click on another photo can take the field away before it loses the keys.
            .onDisappear { end(name) }
    }

    private func end(_ name: String?) {
        guard !isFinished else { return }
        isFinished = true
        finish(name)
    }
}

/// What runs, what is paused and what is new. Nothing when there is nothing to say.
private struct SidebarFooter: View {
    let model: WindowModel
    let actions: SidebarActions

    private var text: AppText { model.text }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let analysis = model.analysis, analysis.processedCount < analysis.totalCount {
                if analysis.isPaused {
                    paused(text.analysisPaused, resume: actions.toggleAnalysis)
                } else if analysis.waitsFor == .power {
                    paused(text.analysisWaitsForPower, resume: actions.useBattery)
                } else if analysis.waitsFor == .cooling {
                    Text(text.analysisWaitsForCooling).foregroundStyle(.secondary)
                } else if analysis.isIndexing {
                    HStack {
                        ProgressView(value: Double(analysis.processedCount), total: Double(analysis.totalCount)) {
                            Text(text.analyzing)
                        } currentValueLabel: {
                            Text("\(analysis.processedCount) / \(analysis.totalCount)").monospacedDigit()
                        }
                        .controlSize(.small)
                        Button(text.pauseAnalysis, symbol: .pauseFill) { actions.toggleAnalysis() }
                            .labelStyle(.iconOnly)
                            .buttonStyle(.borderless)
                            .help(text.pauseAnalysis)
                    }
                }
            }
            if model.isWatchingPaused { paused(text.watchingPaused, resume: actions.toggleWatching) }
            if let release = model.newRelease {
                Button(text.updateVerso, symbol: .arrowDownCircle) { actions.showUpdate() }
                    .mainButton()
                    .help(text.updateAvailable(release.version))
            }
            Button(text.addFolder, symbol: .plus) { actions.addFolder() }.buttonStyle(.borderless)
        }
        .textStyle(.callout)
        .lineLimit(2)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
    }

    private func paused(_ title: String, resume: @escaping () -> Void) -> some View {
        HStack {
            Text(title).foregroundStyle(.secondary)
            Spacer()
            Button(text.resume, action: resume).controlSize(.small)
        }
    }
}
