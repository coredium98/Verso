import AppKit
import UniformTypeIdentifiers

/// The other apps of this Mac that open photos.
@MainActor
enum PhotoApps {
    struct App: Encodable, Equatable, Sendable {
        /// Where the app is.
        let id: String
        let name: String
        /// macOS opens all of these photos with it.
        let isDefault: Bool
        /// It is made to work on photos, rather than only to show them.
        var isForPhotos = false
    }

    private static let photoCategories: Set = ["public.app-category.photography", "public.app-category.graphics-design"]

    /// The apps of this Mac that open photos, and those that the person found alone.
    static func installed(added: [String]) -> [App] {
        let formats = [UTType.jpeg, .tiff, .png, .heic]
        let found = formats.flatMap { NSWorkspace.shared.urlsForApplications(toOpen: $0) }.filter(isForPeople)
        let others = added.map { URL(fileURLWithPath: $0) }.filter { FileManager.default.fileExists(atPath: $0.path) }
        let usual = NSWorkspace.shared.urlForApplication(toOpen: UTType.jpeg)
        var (ids, names) = (Set<URL>(), Set<String>())
        return (found + others)
            .filter { ids.insert($0).inserted }
            .map { App(id: $0.path, name: name(of: $0), isDefault: $0 == usual, isForPhotos: isForPhotos($0)) }
            .filter { names.insert($0.name).inserted }
            .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    /// Developer tools keep browsers and other apps in hidden folders. Nobody opens a photo with them.
    private static func isForPeople(_ app: URL) -> Bool {
        app != Bundle.main.bundleURL && !app.pathComponents.contains { $0.hasPrefix(".") }
    }

    /// An app that says it is about photography or drawing, or that changes pictures. The apps of macOS
    /// do other things too: a person can choose one, but Verso does not offer it.
    private static func isForPhotos(_ app: URL) -> Bool {
        guard !app.path.hasPrefix("/System/"), let info = Bundle(url: app)?.infoDictionary else { return false }
        if let category = info["LSApplicationCategoryType"] as? String { return photoCategories.contains(category) }
        let documents = info["CFBundleDocumentTypes"] as? [[String: Any]] ?? []
        return documents.contains { document in
            let types = document["LSItemContentTypes"] as? [String] ?? []
            return document["CFBundleTypeRole"] as? String == "Editor"
                && types.contains { UTType($0)?.conforms(to: .image) == true }
        }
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
            .filter { app in isForPeople(app) && common.allSatisfy { $0.contains(app) } }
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

    static func icon(of app: String) -> NSImage {
        let icon = NSWorkspace.shared.icon(forFile: app)
        icon.size = NSSize(width: 16, height: 16)
        return icon
    }

    /// The person looks for an app, or cancels.
    static func choose(_ message: String, prompt: String) async -> String? {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.application]
        panel.directoryURL = FileManager.default.urls(for: .applicationDirectory, in: .localDomainMask).first
        panel.message = message
        panel.prompt = prompt
        return await panel.ask() ? panel.url?.path : nil
    }

    static func open(_ paths: [String], with appPath: String) async throws {
        let photos = paths.map { URL(fileURLWithPath: $0) }
        let app = URL(fileURLWithPath: appPath)
        guard !photos.isEmpty else { return }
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
