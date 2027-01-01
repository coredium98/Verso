import SwiftUI

/// What the window shows before the first folder.
struct NoFolderView: View {
    let model: WindowModel
    let addFolder: () -> Void
    let addFolders: ([URL]) -> Void

    var body: some View {
        // Nothing until the core listed the folders: they are almost always there.
        if model.isReady {
            ContentUnavailableView {
                Label(model.text.noWatchedFolder, symbol: .photoOnRectangle)
            } description: {
                Text(model.text.noWatchedFolderNote)
            } actions: {
                Button(model.text.addFolder, action: addFolder).buttonStyle(.borderedProminent)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .contentShape(.rect)
            .dropDestination(for: URL.self) { urls, _ in
                let folders = urls.filter(\.isFolder)
                if !folders.isEmpty { addFolders(folders) }
                return !folders.isEmpty
            }
        }
    }
}
