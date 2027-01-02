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
                Label(model.text.welcome, symbol: .photoOnRectangle)
            } description: {
                Text(model.text.welcomeNote).textStyle(.title3)
            } actions: {
                Button(action: addFolder) { Text(model.text.chooseFolder).padding(.horizontal, 12) }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.extraLarge)
                    .keyboardShortcut(.defaultAction)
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
