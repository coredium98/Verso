import SwiftUI
import VersoSystem

/// The watched folders with their subfolders, and the albums, as a sidebar of macOS.
struct SidebarView: View {
    let model: WindowModel
    let actions: SidebarActions

    var body: some View {
        List(selection: selection) {
            Section(model.text.watchedFolders) {
                ForEach(model.folders) { folder in
                    FolderRow(folder: folder, model: model, actions: actions)
                }
            }
            if !model.albums.isEmpty {
                Section(model.text.albums) {
                    ForEach(model.albums) { album in
                        SidebarLabel(
                            item: album,
                            symbol: album.isSmart == true ? .gearshape : .rectangleStack,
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
            SidebarFooter(model: model, actions: actions)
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
    let text: AppText
    let actions: SidebarActions

    var body: some View {
        Label(item.name, symbol: symbol)
            .badge(item.detail.isEmpty ? nil : Text(item.detail))
            .foregroundStyle(item.isPaused ? .secondary : .primary)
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
}

private struct SidebarFooter: View {
    let model: WindowModel
    let actions: SidebarActions

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let analysis = model.analysis, analysis.processedCount < analysis.totalCount,
               analysis.isIndexing || analysis.isPaused {
                HStack {
                    ProgressView(value: Double(analysis.processedCount), total: Double(analysis.totalCount)) {
                        Text(analysis.isPaused ? model.text.analysisPaused : model.text.analyzing)
                    } currentValueLabel: {
                        Text("\(analysis.processedCount) / \(analysis.totalCount)").monospacedDigit()
                    }
                    .controlSize(.small)
                    button(
                        analysis.isPaused ? model.text.resumeAnalysis : model.text.pauseAnalysis,
                        symbol: analysis.isPaused ? .playFill : .pauseFill,
                        action: actions.toggleAnalysis
                    )
                }
            }
            HStack {
                button(model.text.addFolder, symbol: .plus, action: actions.addFolder)
                Text(model.isWatchingPaused ? model.text.watchingPaused : model.text.watching)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                Spacer()
                button(
                    model.isWatchingPaused ? model.text.resumeWatching : model.text.pauseWatching,
                    symbol: model.isWatchingPaused ? .playFill : .pauseFill,
                    action: actions.toggleWatching
                )
            }
        }
        .font(.callout)
        .padding(12)
    }

    private func button(_ title: String, symbol: Symbol, action: @escaping () -> Void) -> some View {
        Button(action: action) { Label(title, symbol: symbol) }
            .labelStyle(.iconOnly)
            .buttonStyle(.borderless)
            .help(title)
    }
}
