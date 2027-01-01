import AppKit
import UniformTypeIdentifiers

/// The other apps of this Mac that open photos.
@MainActor
enum PhotoApps {
    struct App: Equatable {
        /// Where the app is.
        let id: String
        let name: String
        /// macOS opens all of these photos with it.
        let isDefault: Bool
    }

    /// The apps that open all of these photos. The one that opens them by default comes first.
    static func apps(for paths: [String]) -> [App] {
        let photos = paths.map { URL(fileURLWithPath: $0) }
        // The photos of a selection rarely have more than a few formats.
        let formats = Dictionary(photos.map { ($0.pathExtension.lowercased(), $0) }) { first, _ in first }
        let perFormat = formats.values.map { NSWorkspace.shared.urlsForApplications(toOpen: $0) }
        guard let first = perFormat.first else { return [] }
        let common = perFormat.dropFirst().map(Set.init)
        let defaults = Set(formats.values.map { NSWorkspace.shared.urlForApplication(toOpen: $0) })
        // Photos of two formats can have two usual apps. Then none is the default of the selection.
        let usual = defaults.count == 1 ? defaults.first ?? nil : nil

        let apps = first
            .filter { app in app != Bundle.main.bundleURL && common.allSatisfy { $0.contains(app) } }
            .map { App(id: $0.path, name: name(of: $0), isDefault: $0 == usual) }
        // An app can be installed twice: the default copy stays, or the one that macOS gives first.
        var names = Set<String>()
        return (apps.filter(\.isDefault) + apps.filter { !$0.isDefault })
            .filter { names.insert($0.name).inserted }
            .sorted {
                $0.isDefault == $1.isDefault
                    ? $0.name.localizedStandardCompare($1.name) == .orderedAscending
                    : $0.isDefault
            }
    }

    static func icon(of app: App) -> NSImage {
        let icon = NSWorkspace.shared.icon(forFile: app.id)
        icon.size = NSSize(width: 16, height: 16)
        return icon
    }

    /// Without `appPath`, the person chooses the app, or cancels.
    static func open(_ paths: [String], with appPath: String?, text: AppText) async throws {
        let photos = paths.map { URL(fileURLWithPath: $0) }
        var app = appPath.map { URL(fileURLWithPath: $0) }
        if app == nil {
            let panel = NSOpenPanel()
            panel.allowedContentTypes = [.application]
            panel.directoryURL = FileManager.default.urls(for: .applicationDirectory, in: .localDomainMask).first
            panel.message = text.chooseApp(for: photos)
            panel.prompt = text.openWithChosenApp
            app = await panel.ask() ? panel.url : nil
        }
        guard let app, !photos.isEmpty else { return }
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, any Error>) in
            NSWorkspace.shared.open(photos, withApplicationAt: app, configuration: .init()) { _, error in
                if let error {
                    done.resume(throwing: error)
                } else {
                    done.resume()
                }
            }
        }
    }

    private static func name(of app: URL) -> String {
        let name = FileManager.default.displayName(atPath: app.path)
        return name.hasSuffix(".app") ? String(name.dropLast(4)) : name
    }
}
