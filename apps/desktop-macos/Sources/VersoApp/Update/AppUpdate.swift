import CryptoKit
import Foundation
import Security
import VersoMetadata

/// Puts a newer Verso in the place of the one that runs.
struct AppUpdate: Sendable {
    enum Failure: Error, Equatable {
        /// What came is not what the release announces.
        case damaged
        case needsNewerMac(String)
        case cannotReplace
    }

    private struct Info: Decodable {
        let identifier: String
        let version: String
        let oldestMac: String?

        enum CodingKeys: String, CodingKey {
            case identifier = "CFBundleIdentifier"
            case version = "CFBundleShortVersionString"
            case oldestMac = "LSMinimumSystemVersion"
        }

        init(of app: URL) throws {
            let data = try Data(contentsOf: app.appending(path: "Contents/Info.plist"))
            self = try PropertyListDecoder().decode(Info.self, from: data)
        }
    }

    let file: UpdateCheck.File
    let version: String
    let app: URL

    /// macOS runs an app that was never moved from a copy that nobody can change, and a disk image is read-only.
    static func canReplace(_ app: URL) -> Bool {
        let files = FileManager.default
        return app.pathExtension == "app" && !app.path.contains("/AppTranslocation/")
            && files.isWritableFile(atPath: app.path)
            && files.isWritableFile(atPath: app.deletingLastPathComponent().path)
    }

    /// A folder on the disk of the app: what is ready there takes its place at once.
    func makeFolder() throws -> URL {
        try FileManager.default.url(for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: app, create: true)
    }

    /// Gives the new app, downloaded in this folder and checked.
    func fetch(in folder: URL, progress: @escaping @Sendable (Double) -> Void) async throws -> URL {
        let watcher = DownloadWatcher(progress)
        let (file, response) = try await URLSession.shared.download(from: file.url, delegate: watcher)
        let archive = folder.appending(path: "update.zip")
        try FileManager.default.moveItem(at: file, to: archive)
        if let status = (response as? HTTPURLResponse)?.statusCode, status != 200 { throw URLError(.badServerResponse) }
        try Task.checkCancellation()
        let new = try await BlockingWork.run { () throws -> URL in
            try checkArchive(archive)
            try Self.unpack(archive, in: folder)
            let new = folder.appending(path: "Verso.app")
            try check(new)
            return new
        }
        try Task.checkCancellation()
        return new
    }

    /// The app that runs keeps what it has open, and must be opened again soon after.
    func install(_ new: URL) throws {
        do {
            _ = try FileManager.default.replaceItemAt(app, withItemAt: new)
        } catch {
            throw Failure.cannotReplace
        }
    }

    /// Opens the app as soon as this process is gone: two of them never run together.
    func openWhenClosed() throws {
        let shell = Process()
        shell.executableURL = URL(fileURLWithPath: "/bin/sh")
        let wait = "while /bin/kill -0 \"$0\" 2>/dev/null; do /bin/sleep 0.2; done; exec /usr/bin/open \"$1\""
        shell.arguments = ["-c", wait, String(ProcessInfo.processInfo.processIdentifier), app.path]
        try shell.run()
    }

    // MARK: - Checks

    private func checkArchive(_ archive: URL) throws {
        let handle = try FileHandle(forReadingFrom: archive)
        defer { try? handle.close() }
        var sum = SHA256()
        while let part = try handle.read(upToCount: 1 << 20), !part.isEmpty { sum.update(data: part) }
        let found = sum.finalize().map { String(format: "%02x", $0) }.joined()
        guard found == file.sha256 else { throw Failure.damaged }
    }

    private static func unpack(_ archive: URL, in folder: URL) throws {
        let ditto = Process()
        ditto.executableURL = URL(fileURLWithPath: "/usr/bin/ditto")
        ditto.arguments = ["-x", "-k", archive.path, folder.path]
        ditto.standardError = FileHandle.nullDevice
        try ditto.run()
        ditto.waitUntilExit()
        guard ditto.terminationStatus == 0 else { throw Failure.damaged }
    }

    private func check(_ new: URL) throws {
        guard let found = try? Info(of: new) else { throw Failure.damaged }
        guard found.identifier == (try Info(of: app)).identifier, found.version == version else { throw Failure.damaged }
        if let oldest = found.oldestMac, !Self.runs(oldest) { throw Failure.needsNewerMac(oldest) }
        guard isSigned(new) else { throw Failure.damaged }
    }

    private static func runs(_ version: String) -> Bool {
        let parts = version.split(separator: ".").compactMap { Int($0) } + [0, 0, 0]
        return ProcessInfo.processInfo.isOperatingSystemAtLeast(
            .init(majorVersion: parts[0], minorVersion: parts[1], patchVersion: parts[2])
        )
    }

    /// Nothing changed since it was signed. When Apple knows who signed the app that runs, the same one signed this.
    private func isSigned(_ new: URL) -> Bool {
        guard let code = Self.code(of: new) else { return false }
        var requirement: SecRequirement?
        if let team = Self.team(of: app) {
            let rule = "anchor apple generic and certificate leaf[subject.OU] = \"\(team)\""
            guard SecRequirementCreateWithString(rule as CFString, [], &requirement) == errSecSuccess else { return false }
        }
        let flags = SecCSFlags(rawValue: kSecCSCheckAllArchitectures | kSecCSCheckNestedCode | kSecCSStrictValidate)
        return SecStaticCodeCheckValidity(code, flags, requirement) == errSecSuccess
    }

    private static func code(of app: URL) -> SecStaticCode? {
        var code: SecStaticCode?
        return SecStaticCodeCreateWithPath(app as CFURL, [], &code) == errSecSuccess ? code : nil
    }

    private static func team(of app: URL) -> String? {
        guard let code = code(of: app) else { return nil }
        var details: CFDictionary?
        let flags = SecCSFlags(rawValue: kSecCSSigningInformation)
        guard SecCodeCopySigningInformation(code, flags, &details) == errSecSuccess else { return nil }
        return (details as? [String: Any])?[kSecCodeInfoTeamIdentifier as String] as? String
    }
}

/// The `async` downloads only tell their progress through their task.
private final class DownloadWatcher: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    private let progress: @Sendable (Double) -> Void
    /// Set once, before the download starts.
    private var watching: NSKeyValueObservation?

    init(_ progress: @escaping @Sendable (Double) -> Void) {
        self.progress = progress
    }

    func urlSession(_ session: URLSession, didCreateTask task: URLSessionTask) {
        watching = task.progress.observe(\.fractionCompleted) { [progress] part, _ in progress(part.fractionCompleted) }
    }
}
