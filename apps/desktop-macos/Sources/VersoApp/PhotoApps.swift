import AppKit
import UniformTypeIdentifiers

/// The other apps of this Mac that open photos.
@MainActor
enum PhotoApps {
    struct App: Encodable, Equatable {
        /// Where the app is.
        let id: String
        let name: String
    }

    /// The apps that open all of these photos. The one that opens them by default comes first.
    static func apps(for paths: [String]) -> [App] {
        let photos = paths.map { URL(fileURLWithPath: $0) }
        // The photos of a selection rarely have more than a few formats.
        let formats = Dictionary(photos.map { ($0.pathExtension.lowercased(), $0) }) { first, _ in first }
        let perFormat = formats.values.map { NSWorkspace.shared.urlsForApplications(toOpen: $0) }
        guard let first = perFormat.first, let photo = photos.first else { return [] }
        let common = perFormat.dropFirst().map(Set.init)
        let usual = NSWorkspace.shared.urlForApplication(toOpen: photo)
        let isDefault = { (app: URL) -> Bool in app == usual }

        var names = Set<String>()
        let apps = first
            .filter { app in app != Bundle.main.bundleURL && common.allSatisfy { $0.contains(app) } }
            .map { (url: $0, app: App(id: $0.path, name: name(of: $0))) }
            // An app can be installed twice. macOS gives the usual copy first.
            .filter { names.insert($0.app.name).inserted }
        return apps
            .sorted {
                let (left, right) = (isDefault($0.url), isDefault($1.url))
                return left == right
                    ? $0.app.name.localizedStandardCompare($1.app.name) == .orderedAscending
                    : left
            }
            .map(\.app)
    }

    /// Without `appPath`, the person chooses the app, or cancels.
    static func open(_ paths: [String], with appPath: String?, chooseText: String) async throws {
        var app = appPath.map { URL(fileURLWithPath: $0) }
        if app == nil {
            let panel = NSOpenPanel()
            panel.allowedContentTypes = [.application]
            panel.directoryURL = FileManager.default.urls(for: .applicationDirectory, in: .localDomainMask).first
            panel.prompt = chooseText
            app = await panel.ask() ? panel.url : nil
        }
        guard let app, !paths.isEmpty else { return }
        let photos = paths.map { URL(fileURLWithPath: $0) }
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
