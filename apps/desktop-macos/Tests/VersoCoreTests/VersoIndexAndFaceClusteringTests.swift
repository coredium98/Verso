import Foundation
import Testing
import VersoCore
import VersoMetadata

@Suite("VersoIndexDB SQLite WAL & FaceClusterer Real Integration Tests")
struct VersoIndexAndFaceClusteringTests {
    private func makePhotoSummary(
        path: String,
        filename: String,
        namedFaces: [FaceRegion] = []
    ) -> MediaMetadataSummary {
        MediaMetadataSummary(
            filePath: path,
            filename: filename,
            mediaKind: .photo,
            fileSizeBytes: 4096,
            pixelWidth: 1600,
            pixelHeight: 1200,
            captureDateRaw: nil,
            cameraMake: nil,
            cameraModel: nil,
            gps: nil,
            city: nil,
            state: nil,
            country: nil,
            sublocation: nil,
            caption: nil,
            people: namedFaces.map(\.name).filter { !$0.isEmpty },
            faceRegions: namedFaces,
            relativeFolder: "1985 - Vacances",
            modifiedAtUnixMs: 1_700_000_000_000,
            isCloudEvicted: false,
            metadataLoaded: true
        )
    }

    @Test("SQLite3 WAL persists 512-D embeddings across reopen, clusters cold-start faces, and enforces same-photo disjointness and dismissals")
    func sqliteWalPersistenceAndColdStartClustering() throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("verso-sqlite-test-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let dbURL = tempDir.appendingPathComponent("verso-index.sqlite")

        var rawA1 = [Float](repeating: 0.01, count: 512)
        rawA1[0] = 0.95; rawA1[1] = 0.22
        var rawA2 = [Float](repeating: 0.01, count: 512)
        rawA2[0] = 0.93; rawA2[1] = 0.25
        var rawA3 = [Float](repeating: 0.01, count: 512)
        rawA3[0] = 0.91; rawA3[1] = 0.27

        var rawB1 = [Float](repeating: 0.01, count: 512)
        rawB1[10] = 0.94; rawB1[11] = 0.24
        var rawB2 = [Float](repeating: 0.01, count: 512)
        rawB2[10] = 0.92; rawB2[11] = 0.26

        let vecA1 = FaceEmbeddingEngine.l2Normalize(rawA1)
        let vecA2 = FaceEmbeddingEngine.l2Normalize(rawA2)
        let vecA3 = FaceEmbeddingEngine.l2Normalize(rawA3)
        let vecB1 = FaceEmbeddingEngine.l2Normalize(rawB1)
        let vecB2 = FaceEmbeddingEngine.l2Normalize(rawB2)

        #expect(abs(FaceEmbeddingEngine.cosineSimilarity(vecA1, vecA2) - 1.0) < 0.02)
        #expect(FaceEmbeddingEngine.cosineSimilarity(vecA1, vecB1) < 0.25)

        do {
            let db = VersoIndexDB(databaseURL: dbURL)
            db.upsertPhotoBatch([
                (
                    media: IndexedMediaRow(
                        filePath: "/archive/001.tif",
                        fileSize: 4096,
                        mtimeMs: 1_700_000_000_000,
                        dhash: 0xABCD,
                        suggestedRotationDeg: 0,
                        ocrDateISO: "1995-07-30",
                        ocrDateRaw: "30 7 '95",
                        ocrText: nil,
                        sceneTags: ["outdoor", "umbrella"]
                    ),
                    faces: [
                        IndexedFaceRow(
                            faceKey: "/archive/001.tif#0",
                            filePath: "/archive/001.tif",
                            x: 0.30,
                            y: 0.40,
                            width: 0.16,
                            height: 0.16,
                            rollDeg: 0,
                            embeddingModel: FaceEmbeddingEngine.arcFaceModelID,
                            embedding: vecA1
                        ),
                        IndexedFaceRow(
                            faceKey: "/archive/001.tif#1",
                            filePath: "/archive/001.tif",
                            x: 0.72,
                            y: 0.42,
                            width: 0.16,
                            height: 0.16,
                            rollDeg: 0,
                            embeddingModel: FaceEmbeddingEngine.arcFaceModelID,
                            embedding: vecB1
                        ),
                    ]
                ),
                (
                    media: IndexedMediaRow(
                        filePath: "/archive/002.tif",
                        fileSize: 4096,
                        mtimeMs: 1_700_000_000_000,
                        dhash: nil,
                        suggestedRotationDeg: 0,
                        ocrDateISO: nil,
                        ocrDateRaw: nil,
                        ocrText: nil,
                        sceneTags: []
                    ),
                    faces: [
                        IndexedFaceRow(
                            faceKey: "/archive/002.tif#0",
                            filePath: "/archive/002.tif",
                            x: 0.48,
                            y: 0.39,
                            width: 0.18,
                            height: 0.18,
                            rollDeg: 0,
                            embeddingModel: FaceEmbeddingEngine.arcFaceModelID,
                            embedding: vecA2
                        )
                    ]
                ),
                (
                    media: IndexedMediaRow(
                        filePath: "/archive/003.tif",
                        fileSize: 4096,
                        mtimeMs: 1_700_000_000_000,
                        dhash: nil,
                        suggestedRotationDeg: 0,
                        ocrDateISO: nil,
                        ocrDateRaw: nil,
                        ocrText: nil,
                        sceneTags: []
                    ),
                    faces: [
                        IndexedFaceRow(
                            faceKey: "/archive/003.tif#0",
                            filePath: "/archive/003.tif",
                            x: 0.52,
                            y: 0.41,
                            width: 0.17,
                            height: 0.17,
                            rollDeg: 0,
                            embeddingModel: FaceEmbeddingEngine.arcFaceModelID,
                            embedding: vecA3
                        ),
                        IndexedFaceRow(
                            faceKey: "/archive/003.tif#1",
                            filePath: "/archive/003.tif",
                            x: 0.78,
                            y: 0.43,
                            width: 0.15,
                            height: 0.15,
                            rollDeg: 0,
                            embeddingModel: FaceEmbeddingEngine.arcFaceModelID,
                            embedding: vecB2
                        ),
                    ]
                ),
            ])
        }

        // Reopen database from disk to verify durable WAL persistence
        let reopened = VersoIndexDB(databaseURL: dbURL)
        let paths = ["/archive/001.tif", "/archive/002.tif", "/archive/003.tif"]
        let mediaMap = reopened.lookupMedia(forPaths: paths)
        #expect(mediaMap["/archive/001.tif"]?.ocrDateISO == "1995-07-30")
        #expect(mediaMap["/archive/001.tif"]?.sceneTags == ["outdoor", "umbrella"])

        let facesMap = reopened.lookupFaces(forPaths: paths, expectedModel: FaceEmbeddingEngine.arcFaceModelID)
        #expect(facesMap["/archive/001.tif"]?.count == 2)

        // 1. Cold start: 0 named faces -> clusters into Person A (3 photos) and Person B (2 photos)
        let coldPhotos = [
            makePhotoSummary(path: "/archive/001.tif", filename: "001.tif"),
            makePhotoSummary(path: "/archive/002.tif", filename: "002.tif"),
            makePhotoSummary(path: "/archive/003.tif", filename: "003.tif"),
        ]
        let coldResult = FaceClusterer.clusterIndexedFaces(
            localPhotos: coldPhotos,
            facesByPath: facesMap,
            dismissedKeys: reopened.loadDismissedKeys(),
            activeModelID: FaceEmbeddingEngine.arcFaceModelID,
            isBiometricLoaded: true
        )
        #expect(coldResult.knownSuggestions.isEmpty)
        #expect(coldResult.unknownClusters.count == 2)
        #expect(coldResult.unknownClusters[0].faces.count == 3)
        #expect(coldResult.unknownClusters[0].distinctPhotoCount == 3)
        #expect(coldResult.unknownClusters[1].faces.count == 2)

        // 2. Active matching: once Person A is named "Papa" on 001.tif, 002.tif and 003.tif become knownSuggestions for "Papa"
        let warmPhotos = [
            makePhotoSummary(
                path: "/archive/001.tif",
                filename: "001.tif",
                namedFaces: [
                    FaceRegion(
                        id: "named-1",
                        name: "Papa",
                        x: 0.30,
                        y: 0.40,
                        width: 0.16,
                        height: 0.16,
                        source: "manual"
                    )
                ]
            ),
            makePhotoSummary(path: "/archive/002.tif", filename: "002.tif"),
            makePhotoSummary(path: "/archive/003.tif", filename: "003.tif"),
        ]
        let warmResult = FaceClusterer.clusterIndexedFaces(
            localPhotos: warmPhotos,
            facesByPath: facesMap,
            dismissedKeys: reopened.loadDismissedKeys(),
            activeModelID: FaceEmbeddingEngine.arcFaceModelID,
            isBiometricLoaded: true
        )
        #expect(warmResult.knownSuggestions.count == 2)
        #expect(warmResult.knownSuggestions.allSatisfy { $0.suggestedName == "Papa" })
        #expect(warmResult.unknownClusters.count == 1)
        #expect(warmResult.unknownClusters[0].faces.count == 2)

        // 3. Rejecting one suggestion persists in SQLite and prevents re-asking
        let rejectedKey = warmResult.knownSuggestions[0].dismissKey
        #expect(reopened.addDismissedKeys([rejectedKey], kind: "face") == 1)

        let afterDismiss = FaceClusterer.clusterIndexedFaces(
            localPhotos: warmPhotos,
            facesByPath: facesMap,
            dismissedKeys: reopened.loadDismissedKeys(),
            activeModelID: FaceEmbeddingEngine.arcFaceModelID,
            isBiometricLoaded: true
        )
        #expect(afterDismiss.knownSuggestions.count == 1)
    }

    @Test("Subfolder navigation read-only mode (indexMissing: false) skips Vision/CoreML extraction while matching named exemplars from parent gallery")
    func subfolderNavigationSkipsIndexingAndUsesParentGallery() async throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("verso-nav-readonly-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let db = VersoIndexDB(databaseURL: tempDir.appendingPathComponent("verso-index.sqlite"))
        let activeModel = FaceEmbeddingEngine.shared.activeModelID

        var rawPapaA = [Float](repeating: 0.01, count: 512)
        rawPapaA[4] = 0.96; rawPapaA[5] = 0.21
        var rawPapaB = [Float](repeating: 0.01, count: 512)
        rawPapaB[4] = 0.94; rawPapaB[5] = 0.23
        let vecPapaA = FaceEmbeddingEngine.l2Normalize(rawPapaA)
        let vecPapaB = FaceEmbeddingEngine.l2Normalize(rawPapaB)

        // Pre-populate startup SQLite index for 1980s/papa.tif and 1995/beach.tif, leaving 1995/unindexed.tif unindexed
        db.upsertPhotoBatch([
            (
                media: IndexedMediaRow(
                    filePath: "/archive/1980s/papa.tif",
                    fileSize: 4096,
                    mtimeMs: 1_700_000_000_000,
                    dhash: 0x1234,
                    suggestedRotationDeg: 0,
                    ocrDateISO: nil,
                    ocrDateRaw: nil,
                    ocrText: nil,
                    sceneTags: []
                ),
                faces: [
                    IndexedFaceRow(
                        faceKey: "/archive/1980s/papa.tif#0",
                        filePath: "/archive/1980s/papa.tif",
                        x: 0.40,
                        y: 0.35,
                        width: 0.18,
                        height: 0.18,
                        rollDeg: 0,
                        embeddingModel: activeModel,
                        embedding: vecPapaA
                    )
                ]
            ),
            (
                media: IndexedMediaRow(
                    filePath: "/archive/1995/beach.tif",
                    fileSize: 4096,
                    mtimeMs: 1_700_000_000_000,
                    dhash: 0x5678,
                    suggestedRotationDeg: 0,
                    ocrDateISO: nil,
                    ocrDateRaw: nil,
                    ocrText: nil,
                    sceneTags: []
                ),
                faces: [
                    IndexedFaceRow(
                        faceKey: "/archive/1995/beach.tif#0",
                        filePath: "/archive/1995/beach.tif",
                        x: 0.52,
                        y: 0.38,
                        width: 0.17,
                        height: 0.17,
                        rollDeg: 0,
                        embeddingModel: activeModel,
                        embedding: vecPapaB
                    )
                ]
            ),
        ])

        let parentNamedPhoto = makePhotoSummary(
            path: "/archive/1980s/papa.tif",
            filename: "papa.tif",
            namedFaces: [
                FaceRegion(
                    id: "papa-ref",
                    name: "Papa",
                    x: 0.40,
                    y: 0.35,
                    width: 0.18,
                    height: 0.18,
                    source: "manual"
                )
            ]
        )
        let subIndexedPhoto = makePhotoSummary(path: "/archive/1995/beach.tif", filename: "beach.tif")
        let subUnindexedPhoto = makePhotoSummary(path: "/archive/1995/unindexed.tif", filename: "unindexed.tif")

        let navAnalysis = await FaceClusterer.analyze(
            items: [subIndexedPhoto, subUnindexedPhoto],
            galleryItems: [parentNamedPhoto, subIndexedPhoto, subUnindexedPhoto],
            indexDB: db,
            indexMissing: false
        )

        // Unindexed photo was NOT inserted into SQLite during subfolder navigation
        let storedMedia = db.lookupMedia(forPaths: ["/archive/1995/unindexed.tif"])
        #expect(storedMedia["/archive/1995/unindexed.tif"] == nil)

        // Pre-indexed photo in 1995 subfolder still matched "Papa" from 1980s parent gallery
        #expect(navAnalysis.indexedPhotoCount == 1)
        #expect(navAnalysis.totalLocalPhotoCount == 2)
        #expect(navAnalysis.knownSuggestions.count == 1)
        #expect(navAnalysis.knownSuggestions[0].suggestedName == "Papa")
        #expect(navAnalysis.knownSuggestions[0].filePath == "/archive/1995/beach.tif")
    }
}
