import Foundation
import SQLite3
import VersoCore

private let SQLITE_TRANSIENT_DESTRUCTOR = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

public struct IndexedMediaRow: Sendable, Equatable {
    public let filePath: String
    public let fileSize: Int64
    public let mtimeMs: Int64
    public let dhash: UInt64?
    public let suggestedRotationDeg: Int
    public let ocrDateISO: String?
    public let ocrDateRaw: String?
    public let ocrText: String?
    public let sceneTags: [String]
    public let sharpnessScore: Double?
    public let detectedColorCast: String?
    public let featurePrint: [Float]

    public init(
        filePath: String,
        fileSize: Int64,
        mtimeMs: Int64,
        dhash: UInt64? = nil,
        suggestedRotationDeg: Int = 0,
        ocrDateISO: String? = nil,
        ocrDateRaw: String? = nil,
        ocrText: String? = nil,
        sceneTags: [String] = [],
        sharpnessScore: Double? = nil,
        detectedColorCast: String? = nil,
        featurePrint: [Float] = []
    ) {
        self.filePath = filePath
        self.fileSize = fileSize
        self.mtimeMs = mtimeMs
        self.dhash = dhash
        self.suggestedRotationDeg = suggestedRotationDeg
        self.ocrDateISO = ocrDateISO
        self.ocrDateRaw = ocrDateRaw
        self.ocrText = ocrText
        self.sceneTags = sceneTags
        self.sharpnessScore = sharpnessScore
        self.detectedColorCast = detectedColorCast
        self.featurePrint = featurePrint
    }
}

public struct IndexedFaceRow: Sendable, Equatable {
    public let faceKey: String
    public let filePath: String
    public let x: Double
    public let y: Double
    public let width: Double
    public let height: Double
    public let rollDeg: Double
    public let embeddingModel: String
    public let embedding: [Float]

    public init(
        faceKey: String,
        filePath: String,
        x: Double,
        y: Double,
        width: Double,
        height: Double,
        rollDeg: Double,
        embeddingModel: String,
        embedding: [Float]
    ) {
        self.faceKey = faceKey
        self.filePath = filePath
        self.x = x
        self.y = y
        self.width = width
        self.height = height
        self.rollDeg = rollDeg
        self.embeddingModel = embeddingModel
        self.embedding = embedding
    }

    public var asFaceRegion: FaceRegion {
        FaceRegion(
            id: faceKey,
            name: "",
            x: x,
            y: y,
            width: width,
            height: height,
            source: embeddingModel
        )
    }
}

public struct VersoIndexStatsDTO: Codable, Sendable, Equatable {
    public let indexedPhotoCount: Int
    public let indexedFaceCount: Int
    public let dismissedSuggestionCount: Int
    public let databaseSizeBytes: Int64
    public let activeFaceModel: String
}

/// Persistent, 100% local SQLite3 WAL index storing biometric face vectors, OCR suggestions, visual tags, and user dismissals.
public final class VersoIndexDB: @unchecked Sendable {
    public static let shared = VersoIndexDB()

    public let databaseURL: URL
    private let lock = NSLock()
    private var db: OpaquePointer?

    public init(databaseURL: URL? = nil) {
        let resolvedURL: URL
        if let custom = databaseURL {
            resolvedURL = custom
        } else {
            let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
                ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support", isDirectory: true)
            let dir = appSupport.appendingPathComponent("Verso", isDirectory: true)
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            resolvedURL = dir.appendingPathComponent("verso-index.sqlite")
        }
        self.databaseURL = resolvedURL
        let parentDir = resolvedURL.deletingLastPathComponent()
        try? FileManager.default.createDirectory(at: parentDir, withIntermediateDirectories: true)
        openAndMigrate()
    }

    deinit {
        lock.lock()
        if let handle = db {
            sqlite3_close(handle)
            db = nil
        }
        lock.unlock()
    }

    private func openAndMigrate() {
        lock.lock()
        defer { lock.unlock() }

        let flags = SQLITE_OPEN_CREATE | SQLITE_OPEN_READWRITE | SQLITE_OPEN_FULLMUTEX
        var handle: OpaquePointer?
        guard sqlite3_open_v2(databaseURL.path, &handle, flags, nil) == SQLITE_OK,
              let handle else {
            if let handle { sqlite3_close(handle) }
            return
        }
        self.db = handle

        let schemaSQL = """
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA foreign_keys = ON;
        PRAGMA temp_store = MEMORY;

        CREATE TABLE IF NOT EXISTS indexed_media (
            file_path TEXT PRIMARY KEY,
            file_size INTEGER NOT NULL,
            mtime_ms INTEGER NOT NULL,
            dhash INTEGER,
            suggested_rotation_deg INTEGER NOT NULL DEFAULT 0,
            ocr_date_iso TEXT,
            ocr_date_raw TEXT,
            ocr_text TEXT,
            scene_tags_json TEXT NOT NULL DEFAULT '[]',
            sharpness_score REAL,
            detected_color_cast TEXT,
            feature_print_blob BLOB,
            indexed_at_ms INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS indexed_faces (
            face_key TEXT PRIMARY KEY,
            file_path TEXT NOT NULL,
            x REAL NOT NULL,
            y REAL NOT NULL,
            width REAL NOT NULL,
            height REAL NOT NULL,
            roll_deg REAL NOT NULL DEFAULT 0,
            embedding_model TEXT NOT NULL,
            embedding_dim INTEGER NOT NULL,
            embedding_blob BLOB NOT NULL,
            FOREIGN KEY (file_path) REFERENCES indexed_media(file_path) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_indexed_faces_file_path ON indexed_faces(file_path);

        CREATE TABLE IF NOT EXISTS dismissed_suggestions (
            dismiss_key TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            created_at_ms INTEGER NOT NULL
        );
        """
        sqlite3_exec(handle, schemaSQL, nil, nil, nil)

        // Safe additive column migrations for existing verso-index.sqlite databases (ignored when column already exists)
        let additiveMigrations = [
            "ALTER TABLE indexed_media ADD COLUMN sharpness_score REAL;",
            "ALTER TABLE indexed_media ADD COLUMN detected_color_cast TEXT;",
            "ALTER TABLE indexed_media ADD COLUMN feature_print_blob BLOB;",
        ]
        for sql in additiveMigrations {
            sqlite3_exec(handle, sql, nil, nil, nil)
        }
    }

    /// Returns cached media rows keyed by `filePath` for the requested paths.
    public func lookupMedia(forPaths paths: [String]) -> [String: IndexedMediaRow] {
        guard !paths.isEmpty else { return [:] }
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return [:] }

        var result: [String: IndexedMediaRow] = [:]
        let chunkSize = 400
        var start = 0

        while start < paths.count {
            let end = min(start + chunkSize, paths.count)
            let slice = Array(paths[start..<end])
            start = end

            let placeholders = Array(repeating: "?", count: slice.count).joined(separator: ",")
            let sql = """
            SELECT file_path, file_size, mtime_ms, dhash, suggested_rotation_deg,
                   ocr_date_iso, ocr_date_raw, ocr_text, scene_tags_json,
                   sharpness_score, detected_color_cast, feature_print_blob
            FROM indexed_media
            WHERE file_path IN (\(placeholders));
            """
            var stmt: OpaquePointer?
            guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let stmt else { continue }
            defer { sqlite3_finalize(stmt) }

            for (i, path) in slice.enumerated() {
                sqlite3_bind_text(stmt, Int32(i + 1), path, -1, SQLITE_TRANSIENT_DESTRUCTOR)
            }

            while sqlite3_step(stmt) == SQLITE_ROW {
                guard let pathPtr = sqlite3_column_text(stmt, 0) else { continue }
                let filePath = String(cString: pathPtr)
                let fileSize = sqlite3_column_int64(stmt, 1)
                let mtimeMs = sqlite3_column_int64(stmt, 2)
                let dhash: UInt64? = sqlite3_column_type(stmt, 3) == SQLITE_NULL
                    ? nil
                    : UInt64(bitPattern: sqlite3_column_int64(stmt, 3))
                let rot = Int(sqlite3_column_int(stmt, 4))
                let ocrDateISO = sqlite3_column_text(stmt, 5).map { String(cString: $0) }
                let ocrDateRaw = sqlite3_column_text(stmt, 6).map { String(cString: $0) }
                let ocrText = sqlite3_column_text(stmt, 7).map { String(cString: $0) }
                let tagsJSON = sqlite3_column_text(stmt, 8).map { String(cString: $0) } ?? "[]"
                let tags = (try? JSONDecoder().decode([String].self, from: Data(tagsJSON.utf8))) ?? []
                let sharpness: Double? = sqlite3_column_type(stmt, 9) == SQLITE_NULL
                    ? nil
                    : sqlite3_column_double(stmt, 9)
                let colorCast = sqlite3_column_text(stmt, 10).map { String(cString: $0) }
                var featurePrint: [Float] = []
                let fpBytes = Int(sqlite3_column_bytes(stmt, 11))
                if fpBytes > 0, fpBytes % MemoryLayout<Float>.size == 0,
                   let blobPtr = sqlite3_column_blob(stmt, 11) {
                    let count = fpBytes / MemoryLayout<Float>.size
                    let floatPtr = blobPtr.bindMemory(to: Float.self, capacity: count)
                    featurePrint = Array(UnsafeBufferPointer(start: floatPtr, count: count))
                }

                result[filePath] = IndexedMediaRow(
                    filePath: filePath,
                    fileSize: fileSize,
                    mtimeMs: mtimeMs,
                    dhash: dhash,
                    suggestedRotationDeg: rot,
                    ocrDateISO: ocrDateISO,
                    ocrDateRaw: ocrDateRaw,
                    ocrText: ocrText,
                    sceneTags: tags,
                    sharpnessScore: sharpness,
                    detectedColorCast: colorCast,
                    featurePrint: featurePrint
                )
            }
        }
        return result
    }

    /// Returns cached face embedding rows grouped by `filePath` for the requested paths.
    /// Models used for the faces of every indexed photo, without loading the faces themselves.
    public func faceModelsByPath() -> [String: Set<String>] {
        lock.lock()
        defer { lock.unlock() }
        var statement: OpaquePointer?
        let sql = "SELECT DISTINCT file_path, embedding_model FROM indexed_faces;"
        guard let db, sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return [:] }
        defer { sqlite3_finalize(statement) }
        var models: [String: Set<String>] = [:]
        while sqlite3_step(statement) == SQLITE_ROW {
            guard let path = sqlite3_column_text(statement, 0),
                  let model = sqlite3_column_text(statement, 1) else { continue }
            models[String(cString: path), default: []].insert(String(cString: model))
        }
        return models
    }

    public func lookupFaces(forPaths paths: [String], expectedModel: String? = nil) -> [String: [IndexedFaceRow]] {
        guard !paths.isEmpty else { return [:] }
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return [:] }

        var result: [String: [IndexedFaceRow]] = [:]
        let chunkSize = 400
        var start = 0

        while start < paths.count {
            let end = min(start + chunkSize, paths.count)
            let slice = Array(paths[start..<end])
            start = end

            let placeholders = Array(repeating: "?", count: slice.count).joined(separator: ",")
            let sql = """
            SELECT face_key, file_path, x, y, width, height, roll_deg, embedding_model, embedding_dim, embedding_blob
            FROM indexed_faces
            WHERE file_path IN (\(placeholders))
            ORDER BY x ASC;
            """
            var stmt: OpaquePointer?
            guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let stmt else { continue }
            defer { sqlite3_finalize(stmt) }

            for (i, path) in slice.enumerated() {
                sqlite3_bind_text(stmt, Int32(i + 1), path, -1, SQLITE_TRANSIENT_DESTRUCTOR)
            }

            while sqlite3_step(stmt) == SQLITE_ROW {
                guard let keyPtr = sqlite3_column_text(stmt, 0),
                      let pathPtr = sqlite3_column_text(stmt, 1),
                      let modelPtr = sqlite3_column_text(stmt, 7) else { continue }

                let modelName = String(cString: modelPtr)
                if let expected = expectedModel, modelName != expected {
                    continue
                }

                let dim = Int(sqlite3_column_int(stmt, 8))
                let byteLen = Int(sqlite3_column_bytes(stmt, 9))
                guard dim > 0, byteLen == dim * MemoryLayout<Float>.size,
                      let blobPtr = sqlite3_column_blob(stmt, 9) else { continue }

                let floatPtr = blobPtr.bindMemory(to: Float.self, capacity: dim)
                let vec = Array(UnsafeBufferPointer(start: floatPtr, count: dim))
                let filePath = String(cString: pathPtr)

                let row = IndexedFaceRow(
                    faceKey: String(cString: keyPtr),
                    filePath: filePath,
                    x: sqlite3_column_double(stmt, 2),
                    y: sqlite3_column_double(stmt, 3),
                    width: sqlite3_column_double(stmt, 4),
                    height: sqlite3_column_double(stmt, 5),
                    rollDeg: sqlite3_column_double(stmt, 6),
                    embeddingModel: modelName,
                    embedding: vec
                )
                result[filePath, default: []].append(row)
            }
        }
        return result
    }

    /// Atomically upserts one photo's AI index entry and replaces its face embedding rows.
    public func upsertPhotoIndex(
        media: IndexedMediaRow,
        faces: [IndexedFaceRow]
    ) {
        upsertPhotoBatch([(media: media, faces: faces)])
    }

    /// Atomically upserts a batch of photo AI index entries and their face embeddings in a single WAL transaction.
    public func upsertPhotoBatch(_ entries: [(media: IndexedMediaRow, faces: [IndexedFaceRow])]) {
        guard !entries.isEmpty else { return }
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return }

        sqlite3_exec(db, "BEGIN IMMEDIATE TRANSACTION;", nil, nil, nil)

        let mediaSQL = """
        INSERT INTO indexed_media (
            file_path, file_size, mtime_ms, dhash, suggested_rotation_deg,
            ocr_date_iso, ocr_date_raw, ocr_text, scene_tags_json,
            sharpness_score, detected_color_cast, feature_print_blob, indexed_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(file_path) DO UPDATE SET
            file_size = excluded.file_size,
            mtime_ms = excluded.mtime_ms,
            dhash = COALESCE(excluded.dhash, indexed_media.dhash),
            suggested_rotation_deg = excluded.suggested_rotation_deg,
            ocr_date_iso = COALESCE(excluded.ocr_date_iso, indexed_media.ocr_date_iso),
            ocr_date_raw = COALESCE(excluded.ocr_date_raw, indexed_media.ocr_date_raw),
            ocr_text = COALESCE(excluded.ocr_text, indexed_media.ocr_text),
            scene_tags_json = CASE
                WHEN excluded.scene_tags_json = '[]' THEN indexed_media.scene_tags_json
                ELSE excluded.scene_tags_json
            END,
            sharpness_score = COALESCE(excluded.sharpness_score, indexed_media.sharpness_score),
            detected_color_cast = COALESCE(excluded.detected_color_cast, indexed_media.detected_color_cast),
            feature_print_blob = COALESCE(excluded.feature_print_blob, indexed_media.feature_print_blob),
            indexed_at_ms = excluded.indexed_at_ms;
        """
        let deleteFacesSQL = "DELETE FROM indexed_faces WHERE file_path = ?;"
        let insertFaceSQL = """
        INSERT INTO indexed_faces (
            face_key, file_path, x, y, width, height, roll_deg, embedding_model, embedding_dim, embedding_blob
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        """

        var mediaStmt: OpaquePointer?
        var delStmt: OpaquePointer?
        var faceStmt: OpaquePointer?

        guard sqlite3_prepare_v2(db, mediaSQL, -1, &mediaStmt, nil) == SQLITE_OK,
              sqlite3_prepare_v2(db, deleteFacesSQL, -1, &delStmt, nil) == SQLITE_OK,
              sqlite3_prepare_v2(db, insertFaceSQL, -1, &faceStmt, nil) == SQLITE_OK,
              let mediaStmt, let delStmt, let faceStmt else {
            if let mediaStmt { sqlite3_finalize(mediaStmt) }
            if let delStmt { sqlite3_finalize(delStmt) }
            if let faceStmt { sqlite3_finalize(faceStmt) }
            sqlite3_exec(db, "ROLLBACK;", nil, nil, nil)
            return
        }

        defer {
            sqlite3_finalize(mediaStmt)
            sqlite3_finalize(delStmt)
            sqlite3_finalize(faceStmt)
        }

        let nowMs = Int64(Date().timeIntervalSince1970 * 1000.0)

        for entry in entries {
            let m = entry.media
            sqlite3_reset(mediaStmt)
            sqlite3_clear_bindings(mediaStmt)

            sqlite3_bind_text(mediaStmt, 1, m.filePath, -1, SQLITE_TRANSIENT_DESTRUCTOR)
            sqlite3_bind_int64(mediaStmt, 2, m.fileSize)
            sqlite3_bind_int64(mediaStmt, 3, m.mtimeMs)
            if let dh = m.dhash {
                sqlite3_bind_int64(mediaStmt, 4, Int64(bitPattern: dh))
            } else {
                sqlite3_bind_null(mediaStmt, 4)
            }
            sqlite3_bind_int(mediaStmt, 5, Int32(m.suggestedRotationDeg))
            if let iso = m.ocrDateISO {
                sqlite3_bind_text(mediaStmt, 6, iso, -1, SQLITE_TRANSIENT_DESTRUCTOR)
            } else {
                sqlite3_bind_null(mediaStmt, 6)
            }
            if let raw = m.ocrDateRaw {
                sqlite3_bind_text(mediaStmt, 7, raw, -1, SQLITE_TRANSIENT_DESTRUCTOR)
            } else {
                sqlite3_bind_null(mediaStmt, 7)
            }
            if let txt = m.ocrText {
                sqlite3_bind_text(mediaStmt, 8, txt, -1, SQLITE_TRANSIENT_DESTRUCTOR)
            } else {
                sqlite3_bind_null(mediaStmt, 8)
            }
            let tagsJSON = (try? JSONEncoder().encode(m.sceneTags)).flatMap { String(data: $0, encoding: .utf8) } ?? "[]"
            sqlite3_bind_text(mediaStmt, 9, tagsJSON, -1, SQLITE_TRANSIENT_DESTRUCTOR)
            if let sharp = m.sharpnessScore {
                sqlite3_bind_double(mediaStmt, 10, sharp)
            } else {
                sqlite3_bind_null(mediaStmt, 10)
            }
            if let cast = m.detectedColorCast {
                sqlite3_bind_text(mediaStmt, 11, cast, -1, SQLITE_TRANSIENT_DESTRUCTOR)
            } else {
                sqlite3_bind_null(mediaStmt, 11)
            }
            if !m.featurePrint.isEmpty {
                m.featurePrint.withUnsafeBytes { rawBuf in
                    _ = sqlite3_bind_blob(
                        mediaStmt,
                        12,
                        rawBuf.baseAddress,
                        Int32(rawBuf.count),
                        SQLITE_TRANSIENT_DESTRUCTOR
                    )
                }
            } else {
                sqlite3_bind_null(mediaStmt, 12)
            }
            sqlite3_bind_int64(mediaStmt, 13, nowMs)
            _ = sqlite3_step(mediaStmt)

            sqlite3_reset(delStmt)
            sqlite3_clear_bindings(delStmt)
            sqlite3_bind_text(delStmt, 1, m.filePath, -1, SQLITE_TRANSIENT_DESTRUCTOR)
            _ = sqlite3_step(delStmt)

            for f in entry.faces where !f.embedding.isEmpty {
                sqlite3_reset(faceStmt)
                sqlite3_clear_bindings(faceStmt)
                sqlite3_bind_text(faceStmt, 1, f.faceKey, -1, SQLITE_TRANSIENT_DESTRUCTOR)
                sqlite3_bind_text(faceStmt, 2, f.filePath, -1, SQLITE_TRANSIENT_DESTRUCTOR)
                sqlite3_bind_double(faceStmt, 3, f.x)
                sqlite3_bind_double(faceStmt, 4, f.y)
                sqlite3_bind_double(faceStmt, 5, f.width)
                sqlite3_bind_double(faceStmt, 6, f.height)
                sqlite3_bind_double(faceStmt, 7, f.rollDeg)
                sqlite3_bind_text(faceStmt, 8, f.embeddingModel, -1, SQLITE_TRANSIENT_DESTRUCTOR)
                sqlite3_bind_int(faceStmt, 9, Int32(f.embedding.count))
                f.embedding.withUnsafeBytes { rawBuf in
                    _ = sqlite3_bind_blob(
                        faceStmt,
                        10,
                        rawBuf.baseAddress,
                        Int32(rawBuf.count),
                        SQLITE_TRANSIENT_DESTRUCTOR
                    )
                }
                _ = sqlite3_step(faceStmt)
            }
        }

        sqlite3_exec(db, "COMMIT;", nil, nil, nil)
    }

    /// Resets `suggested_rotation_deg` to `0` after lossless rotation so the UI clears rotation hints immediately.
    public func clearSuggestedRotation(forPaths paths: [String]) {
        guard !paths.isEmpty else { return }
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return }

        sqlite3_exec(db, "BEGIN IMMEDIATE TRANSACTION;", nil, nil, nil)
        let sql = "UPDATE indexed_media SET suggested_rotation_deg = 0 WHERE file_path = ?;"
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let stmt else {
            sqlite3_exec(db, "ROLLBACK;", nil, nil, nil)
            return
        }
        defer { sqlite3_finalize(stmt) }

        for path in paths {
            sqlite3_reset(stmt)
            sqlite3_clear_bindings(stmt)
            sqlite3_bind_text(stmt, 1, path, -1, SQLITE_TRANSIENT_DESTRUCTOR)
            _ = sqlite3_step(stmt)
        }
        sqlite3_exec(db, "COMMIT;", nil, nil, nil)
    }

    public func addDismissedKeys(_ keys: [String], kind: String) -> Int {
        let cleaned = keys.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        guard !cleaned.isEmpty else { return 0 }

        lock.lock()
        defer { lock.unlock() }
        guard let db else { return 0 }

        sqlite3_exec(db, "BEGIN IMMEDIATE TRANSACTION;", nil, nil, nil)
        let sql = """
        INSERT OR REPLACE INTO dismissed_suggestions (dismiss_key, kind, created_at_ms)
        VALUES (?, ?, ?);
        """
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let stmt else {
            sqlite3_exec(db, "ROLLBACK;", nil, nil, nil)
            return 0
        }
        defer { sqlite3_finalize(stmt) }

        let nowMs = Int64(Date().timeIntervalSince1970 * 1000.0)
        var inserted = 0
        for key in cleaned {
            sqlite3_reset(stmt)
            sqlite3_clear_bindings(stmt)
            sqlite3_bind_text(stmt, 1, key, -1, SQLITE_TRANSIENT_DESTRUCTOR)
            sqlite3_bind_text(stmt, 2, kind, -1, SQLITE_TRANSIENT_DESTRUCTOR)
            sqlite3_bind_int64(stmt, 3, nowMs)
            if sqlite3_step(stmt) == SQLITE_DONE {
                inserted += 1
            }
        }
        sqlite3_exec(db, "COMMIT;", nil, nil, nil)
        return inserted
    }

    public func loadDismissedKeys(kind: String? = nil) -> Set<String> {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return [] }

        let sql = kind != nil
            ? "SELECT dismiss_key FROM dismissed_suggestions WHERE kind = ?;"
            : "SELECT dismiss_key FROM dismissed_suggestions;"
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let stmt else { return [] }
        defer { sqlite3_finalize(stmt) }

        if let kind {
            sqlite3_bind_text(stmt, 1, kind, -1, SQLITE_TRANSIENT_DESTRUCTOR)
        }

        var keys = Set<String>()
        while sqlite3_step(stmt) == SQLITE_ROW {
            if let ptr = sqlite3_column_text(stmt, 0) {
                keys.insert(String(cString: ptr))
            }
        }
        return keys
    }

    public func stats(activeFaceModel: String) -> VersoIndexStatsDTO {
        lock.lock()
        defer { lock.unlock() }

        var photoCount = 0
        var faceCount = 0
        var dismissedCount = 0

        if let db {
            func scalarCount(_ table: String) -> Int {
                var stmt: OpaquePointer?
                guard sqlite3_prepare_v2(db, "SELECT COUNT(*) FROM \(table);", -1, &stmt, nil) == SQLITE_OK,
                      let stmt else { return 0 }
                defer { sqlite3_finalize(stmt) }
                if sqlite3_step(stmt) == SQLITE_ROW {
                    return Int(sqlite3_column_int64(stmt, 0))
                }
                return 0
            }
            photoCount = scalarCount("indexed_media")
            faceCount = scalarCount("indexed_faces")
            dismissedCount = scalarCount("dismissed_suggestions")
        }

        let sizeBytes = (try? FileManager.default.attributesOfItem(atPath: databaseURL.path)[.size] as? NSNumber)?.int64Value ?? 0
        return VersoIndexStatsDTO(
            indexedPhotoCount: photoCount,
            indexedFaceCount: faceCount,
            dismissedSuggestionCount: dismissedCount,
            databaseSizeBytes: sizeBytes,
            activeFaceModel: activeFaceModel
        )
    }

    public func clearAll() {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return }
        sqlite3_exec(
            db,
            "DELETE FROM indexed_faces; DELETE FROM indexed_media; DELETE FROM dismissed_suggestions;",
            nil,
            nil,
            nil
        )
    }
}
