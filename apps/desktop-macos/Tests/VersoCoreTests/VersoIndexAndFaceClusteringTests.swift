import Foundation
import Testing
import VersoCore
import VersoMetadata

@Suite("VersoIndexDB SQLite WAL & FaceClusterer Real Integration Tests")
struct VersoIndexAndFaceClusteringTests {
    private func makePhotoSummary(
        path: String,
        filename: String,
        relativeFolder: String = "1985 - Vacances",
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
            relativeFolder: relativeFolder,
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

    @Test("FaceClusterer tags visual duplicate scans and copy subfolders with a shared visualDuplicateGroupID and prefers non-copy originals first")
    func visualDuplicateScansAreGroupedInsideFaceClusters() async throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("verso-vdup-cluster-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let db = VersoIndexDB(databaseURL: tempDir.appendingPathComponent("verso-index.sqlite"))
        let activeModel = FaceEmbeddingEngine.shared.activeModelID

        var rawFace = [Float](repeating: 0.01, count: 512)
        rawFace[2] = 0.96; rawFace[3] = 0.21
        let vec = FaceEmbeddingEngine.l2Normalize(rawFace)

        let p040 = "/archive/2000 - Mariage/256368 - Mariage - 040.tif"
        let p040Copy = "/archive/2000 - Mariage/Mariage Julie copy/256368 - Mariage - 040 copy.tif"
        let p047 = "/archive/2000 - Mariage/256368 - Mariage - 047.tif"
        let p047Copy = "/archive/2000 - Mariage/Mariage Julie copy/256368 - Mariage - 047 copy.tif"
        let pOther = "/archive/2000 - Mariage/256368 - Mariage - 099.tif"

        // 040 and 047 differ by 2 dHash bits (same print rescanned); 099 is a completely different photo
        let hash040: UInt64 = 0x1C38_92A0_4410_0F00
        let hash047: UInt64 = hash040 ^ 0b11
        let hashOther: UInt64 = 0xE3C7_6D5F_BBEF_F0FF

        db.upsertPhotoBatch([
            (
                media: IndexedMediaRow(filePath: p040Copy, fileSize: 100, mtimeMs: 1, dhash: hash040),
                faces: [IndexedFaceRow(faceKey: "\(p040Copy)#0", filePath: p040Copy, x: 0.29, y: 0.33, width: 0.07, height: 0.11, rollDeg: 0, embeddingModel: activeModel, embedding: vec)]
            ),
            (
                media: IndexedMediaRow(filePath: p040, fileSize: 100, mtimeMs: 1, dhash: hash040),
                faces: [IndexedFaceRow(faceKey: "\(p040)#0", filePath: p040, x: 0.29, y: 0.33, width: 0.07, height: 0.11, rollDeg: 0, embeddingModel: activeModel, embedding: vec)]
            ),
            (
                media: IndexedMediaRow(filePath: p047Copy, fileSize: 100, mtimeMs: 1, dhash: hash047),
                faces: [IndexedFaceRow(faceKey: "\(p047Copy)#0", filePath: p047Copy, x: 0.29, y: 0.35, width: 0.07, height: 0.11, rollDeg: 0, embeddingModel: activeModel, embedding: vec)]
            ),
            (
                media: IndexedMediaRow(filePath: p047, fileSize: 100, mtimeMs: 1, dhash: hash047),
                faces: [IndexedFaceRow(faceKey: "\(p047)#0", filePath: p047, x: 0.29, y: 0.35, width: 0.07, height: 0.11, rollDeg: 0, embeddingModel: activeModel, embedding: vec)]
            ),
            (
                media: IndexedMediaRow(filePath: pOther, fileSize: 100, mtimeMs: 1, dhash: hashOther),
                faces: [IndexedFaceRow(faceKey: "\(pOther)#0", filePath: pOther, x: 0.55, y: 0.42, width: 0.08, height: 0.12, rollDeg: 0, embeddingModel: activeModel, embedding: vec)]
            ),
        ])

        let photos = [
            makePhotoSummary(path: p040Copy, filename: "256368 - Mariage - 040 copy.tif", relativeFolder: "2000 - Mariage/Mariage Julie copy"),
            makePhotoSummary(path: p040, filename: "256368 - Mariage - 040.tif", relativeFolder: "2000 - Mariage"),
            makePhotoSummary(path: p047Copy, filename: "256368 - Mariage - 047 copy.tif", relativeFolder: "2000 - Mariage/Mariage Julie copy"),
            makePhotoSummary(path: p047, filename: "256368 - Mariage - 047.tif", relativeFolder: "2000 - Mariage"),
            makePhotoSummary(path: pOther, filename: "256368 - Mariage - 099.tif", relativeFolder: "2000 - Mariage"),
        ]

        let analysis = await FaceClusterer.analyze(
            items: photos,
            indexDB: db,
            indexMissing: false
        )

        #expect(analysis.unknownClusters.count == 1)
        let faces = analysis.unknownClusters[0].faces
        #expect(faces.count == 5)

        let byPath = Dictionary(uniqueKeysWithValues: faces.map { ($0.filePath, $0) })
        let expectedGroup = "vdup-\(p040)"
        #expect(byPath[p040]?.visualDuplicateGroupID == expectedGroup)
        #expect(byPath[p040Copy]?.visualDuplicateGroupID == expectedGroup)
        #expect(byPath[p047]?.visualDuplicateGroupID == expectedGroup)
        #expect(byPath[p047Copy]?.visualDuplicateGroupID == expectedGroup)
        #expect(byPath[pOther]?.visualDuplicateGroupID == nil)

        // Lead face in the cluster must be a non-copy shallow original, not a file inside "Mariage Julie copy"
        #expect(faces.first?.relativeFolder == "2000 - Mariage")
    }
}
