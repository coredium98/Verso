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

    public struct Rename: Encodable, Sendable {
        public let from: String
        public let to: String

        public init(from: String, to: String) {
            self.from = from
            self.to = to
        }
    }

    public struct CoreError: LocalizedError, Sendable {
        public let message: String
        public var errorDescription: String? { message }
    }

    private struct Configuration: Encodable {
        let undoDirectory: String
        let exiftoolDirectories: [String]
    }

    private struct Reply<Value: Decodable>: Decodable {
        let ok: Value?
        let error: String?
    }

    /// `undoDirectory` keeps the metadata undo history between two launches.
    public init(undoDirectory: URL) {
        let configuration = Configuration(
            undoDirectory: undoDirectory.path,
            exiftoolDirectories: Self.exiftoolDirectories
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

    /// Reverts the latest metadata action. Photos that could not be restored stay in the history.
    public func undoMetadata() throws -> [FileOutcome] {
        try call("undoMetadata", Optional<Int>.none)
    }

    /// When the latest metadata action started. `nil` when there is nothing to undo.
    public var latestMetadataActionDate: Date? {
        let milliseconds: Double?? = try? call("latestMetadataActionAt", Optional<Int>.none)
        return milliseconds.flatMap { $0 }.map { Date(timeIntervalSince1970: $0 / 1000) }
    }

    public var canUndoMetadata: Bool { latestMetadataActionDate != nil }

    /// Keeps the metadata undo history valid after files or folders were renamed or moved.
    public func followRenames(_ renames: [Rename]) {
        guard !renames.isEmpty else { return }
        let _: Int?? = try? call("followRenames", renames)
    }

    private func call<Result: Decodable>(_ command: String, _ payload: some Encodable) throws -> Result {
        let reply = try verso_core_call(handle, command, Self.encode(payload))
        defer { verso_string_free(reply) }
        let decoded = try JSONDecoder().decode(Reply<Result>.self, from: Data(String(cString: reply).utf8))
        if let message = decoded.error {
            throw CoreError(message: message)
        }
        if let value = decoded.ok {
            return value
        }
        // `ok` was null: only commands with an optional result answer that.
        return try JSONDecoder().decode(Result.self, from: Data("null".utf8))
    }

    private static func encode(_ value: some Encodable) throws -> String {
        String(decoding: try JSONEncoder().encode(value), as: UTF8.self)
    }

    private static var exiftoolDirectories: [String] {
        var directories: [String] = []
        if let resources = Bundle.main.resourceURL {
            directories.append(resources.appendingPathComponent("exiftool").path)
        }
        #if DEBUG
        // `swift run` and `swift test` use the copy fetched by scripts/build-core.sh.
        let repository = (0..<5).reduce(URL(fileURLWithPath: #filePath)) { url, _ in
            url.deletingLastPathComponent()
        }
        directories.append(repository.appendingPathComponent(".cache/exiftool/macos").path)
        #endif
        return directories
    }
}
