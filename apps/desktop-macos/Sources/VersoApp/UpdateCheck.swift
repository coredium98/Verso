import Foundation
import VersoSystem

/// Asks GitHub for the latest version of Verso. Nothing is sent about the person or the photos.
@MainActor
struct UpdateCheck {
    struct Release: Decodable, Equatable, Sendable {
        let version: String
        let url: URL
    }

    private static let latest = URL(string: "https://api.github.com/repos/coredium98/Verso/releases/latest")
    private static let skippedKey = "SkippedVersion"

    static let current = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.0.0"

    let folders: WatchedFolders

    /// A version that the person does not want to hear about again.
    var skipped: String? {
        get { UserDefaults.standard.string(forKey: Self.skippedKey) }
        nonmutating set { UserDefaults.standard.set(newValue, forKey: Self.skippedKey) }
    }

    /// Nothing when this version is the latest one.
    func look() async throws -> Release? {
        guard let latest = Self.latest else { return nil }
        var request = URLRequest(url: latest)
        request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        let (answer, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        // No version was published yet.
        if status == 404 { return nil }
        guard status == 200 else { throw URLError(.badServerResponse) }
        return try await read(String(decoding: answer, as: UTF8.self), current: Self.current)
    }

    /// The shared core compares the versions, as on Windows.
    func read(_ release: String, current: String) async throws -> Release? {
        let version = String(decoding: try JSONEncoder().encode(current), as: UTF8.self)
        let answer = try await folders.forward("readRelease", payload: "{\"current\":\(version),\"release\":\(release)}")
        return try JSONDecoder().decode(Release?.self, from: Data(answer.text.utf8))
    }
}
