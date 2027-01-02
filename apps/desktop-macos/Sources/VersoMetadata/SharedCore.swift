import CVersoCore
import Foundation

/// Swift entry point to the Rust core shared with the Windows app (`crates/verso-ffi`).
///
/// Calls block until the core is done: run them away from the main actor.
public final class SharedCore: @unchecked Sendable {
    // The core synchronizes its own state, so the handle can be used from any thread.
    private let handle: OpaquePointer

    public struct MetadataEdit: Encodable, Sendable {
        public let path: String
        public let patch: MediaMetadataPatch

        public init(path: String, patch: MediaMetadataPatch) {
            self.path = path
            self.patch = patch
        }
    }

    public struct FileOutcome: Decodable, Sendable {
        public struct Failure: Decodable, Sendable {
            /// Stable code, translated by the interface.
            public let code: String
            public let detail: String
        }

        public let path: String
        public let error: Failure?
    }

    public struct CoreError: LocalizedError, Sendable {
        public let message: String
        public var errorDescription: String? { message }
    }

    private struct Configuration: Encodable {
        let undoDirectory: String
        let indexFile: String
        let stateFile: String
        let language: String
        let exiftoolDirectories: [String]
        let describerDirectories: [String]
    }

    private struct Failure: Decodable {
        let error: String
    }

    /// `directory` keeps the settings, the undo history and the photo index between two launches.
    /// `language` is used until the person chooses one.
    public init(directory: URL, language: String) {
        let configuration = Configuration(
            undoDirectory: directory.appendingPathComponent("metadata-undo").path,
            indexFile: directory.appendingPathComponent("verso-index.sqlite").path,
            stateFile: directory.appendingPathComponent("state.json").path,
            language: language,
            exiftoolDirectories: Self.exiftoolDirectories,
            describerDirectories: Self.fetched("describer")
        )
        guard let json = try? Self.encode(configuration), let handle = verso_core_create(json) else {
            preconditionFailure("The shared core rejected its configuration")
        }
        self.handle = handle
    }

    deinit {
        verso_core_destroy(handle)
    }

    public func applyMetadata(_ edits: [MetadataEdit], undoGroup: String) throws -> [FileOutcome] {
        struct Request: Encodable {
            let edits: [MetadataEdit]
            let undoGroup: String
        }
        return try call("applyMetadata", Request(edits: edits, undoGroup: undoGroup))
    }

    public func rotatePhotos(_ paths: [String], degreesClockwise: Int, undoGroup: String) throws -> [FileOutcome] {
        struct Request: Encodable {
            let paths: [String]
            let degreesClockwise: Int
            let undoGroup: String
        }
        return try call(
            "rotatePhotos",
            Request(paths: paths, degreesClockwise: degreesClockwise, undoGroup: undoGroup)
        )
    }

    public enum CopyKind: String, Encodable, Sendable { case restored, part }

    /// Names for copies that will appear beside a photo. Asked before they do, so that the automatic
    /// numbers leave them alone.
    public func copyPaths(of photo: URL, _ kind: CopyKind, count: Int = 1) throws -> [URL] {
        struct Request: Encodable { let photo: String, kind: CopyKind, count: Int }
        let paths: [String] = try call("copyPaths", Request(photo: photo.path, kind: kind, count: count))
        return paths.map(URL.init(fileURLWithPath:))
    }

    /// The photos and videos of an album, of a watched folder or of one of its subfolders.
    public func listMedia(
        ruleID: String,
        subfolder: String? = nil,
        recursive: Bool = true
    ) throws -> [MetadataReader.File] {
        struct Request: Encodable {
            let ruleID: String
            let relativeSubfolderPath: String?
            let recursive: Bool
        }
        struct File: Decodable {
            let path: String
            let relativeFolder: String
        }
        let files: [File] = try call(
            "listMedia",
            Request(ruleID: ruleID, relativeSubfolderPath: subfolder, recursive: recursive)
        )
        return files.map { ($0.path, $0.relativeFolder) }
    }

    /// Waits for the core without holding a thread that the rest of the app needs.
    public func inBackground<Value: Sendable>(
        _ work: @escaping @Sendable (SharedCore) throws -> Value
    ) async throws -> Value {
        try await BlockingWork.run { [self] () throws -> Value in try work(self) }
    }

    public func call<Result: Decodable>(_ command: String, _ payload: some Encodable) throws -> Result {
        try JSONDecoder().decode(Result.self, from: Data(callJSON(command, payload).text.utf8))
    }

    public func callJSON(_ command: String, _ payload: some Encodable) throws -> CoreJSON {
        try call(command, json: Self.encode(payload))
    }

    /// The core answers `{"ok":result}` or `{"error":message}`. The result is not decoded.
    public func call(_ command: String, json payload: String) throws -> CoreJSON {
        let pointer = verso_core_call(handle, command, payload)
        defer { verso_string_free(pointer) }
        let reply = String(cString: pointer)
        let success = "{\"ok\":"
        guard reply.hasPrefix(success) else {
            throw CoreError(
                message: try JSONDecoder().decode(Failure.self, from: Data(reply.utf8)).error
            )
        }
        return CoreJSON(text: String(reply.dropFirst(success.count).dropLast()))
    }

    private static func encode(_ value: some Encodable) throws -> String {
        String(decoding: try JSONEncoder().encode(value), as: UTF8.self)
    }

    private static var exiftoolDirectories: [String] {
        var directories: [String] = []
        if let resources = Bundle.main.resourceURL {
            directories.append(resources.appendingPathComponent("exiftool").path)
        }
        return directories + fetched("exiftool")
    }

    /// `swift run` and `swift test` use the copies fetched by scripts/build-core.sh.
    private static func fetched(_ program: String) -> [String] {
        #if DEBUG
        let repository = (0..<5).reduce(URL(fileURLWithPath: #filePath)) { url, _ in
            url.deletingLastPathComponent()
        }
        return [repository.appendingPathComponent(".cache/\(program)/macos").path]
        #else
        return []
        #endif
    }
}

/// Result of the core that goes to the interface as it is. Its fields are described once, in Rust.
public struct CoreJSON: Sendable, Equatable {
    public let text: String

    public init(text: String) {
        self.text = text
    }
}
