import Foundation
import VersoCore

public struct ClusteredFaceItemDTO: Codable, Sendable, Equatable {
    public let id: String
    public let dismissKey: String
    public let filePath: String
    public let filename: String
    public let relativeFolder: String
    public let modifiedAtUnixMs: Int64
    public let faceRegion: FaceRegion
    public let similarityPct: Int
    public let visualDuplicateGroupID: String?

    public init(
        id: String,
        dismissKey: String,
        filePath: String,
        filename: String,
        relativeFolder: String,
        modifiedAtUnixMs: Int64,
        faceRegion: FaceRegion,
        similarityPct: Int,
        visualDuplicateGroupID: String? = nil
    ) {
        self.id = id
        self.dismissKey = dismissKey
        self.filePath = filePath
        self.filename = filename
        self.relativeFolder = relativeFolder
        self.modifiedAtUnixMs = modifiedAtUnixMs
        self.faceRegion = faceRegion
        self.similarityPct = similarityPct
        self.visualDuplicateGroupID = visualDuplicateGroupID
    }
}

public struct UnknownFaceClusterDTO: Codable, Sendable, Equatable {
    public let clusterID: String
    public let faces: [ClusteredFaceItemDTO]
    public let distinctPhotoCount: Int
    public let averageSimilarityPct: Int

    public init(
        clusterID: String,
        faces: [ClusteredFaceItemDTO],
        distinctPhotoCount: Int,
        averageSimilarityPct: Int
    ) {
        self.clusterID = clusterID
        self.faces = faces
        self.distinctPhotoCount = distinctPhotoCount
        self.averageSimilarityPct = averageSimilarityPct
    }
}

public struct PeopleAnalysisDTO: Codable, Sendable, Equatable {
    public let engineName: String
    public let isBiometricModelLoaded: Bool
    public let indexedPhotoCount: Int
    public let totalLocalPhotoCount: Int
    public let knownSuggestions: [FaceSuggestion]
    public let unknownClusters: [UnknownFaceClusterDTO]

    public init(
        engineName: String,
        isBiometricModelLoaded: Bool,
        indexedPhotoCount: Int,
        totalLocalPhotoCount: Int,
        knownSuggestions: [FaceSuggestion],
        unknownClusters: [UnknownFaceClusterDTO]
    ) {
        self.engineName = engineName
        self.isBiometricModelLoaded = isBiometricModelLoaded
        self.indexedPhotoCount = indexedPhotoCount
        self.totalLocalPhotoCount = totalLocalPhotoCount
        self.knownSuggestions = knownSuggestions
        self.unknownClusters = unknownClusters
    }
}

/// Unsupervised agglomerative face clusterer + incremental active-learning matcher backed by `VersoIndexDB`.
public enum FaceClusterer {
    private struct CandidateFace {
        let row: IndexedFaceRow
        let item: MediaMetadataSummary
        let clusterDismissKey: String
    }

    public static func makeKnownDismissKey(filePath: String, x: Double, y: Double, personName: String) -> String {
        let qx = Int((x * 100.0).rounded())
        let qy = Int((y * 100.0).rounded())
        return "face:\(filePath):\(qx):\(qy):\(personName.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())"
    }

    public static func makeClusterDismissKey(filePath: String, x: Double, y: Double) -> String {
        let qx = Int((x * 100.0).rounded())
        let qy = Int((y * 100.0).rounded())
        return "cluster:\(filePath):\(qx):\(qy)"
    }

    /// Indexes unindexed/modified local photos into `indexDB` only when `indexMissing == true` (startup or manual rescan),
    /// then returns both:
    /// 1) `knownSuggestions` ("Is this also Papa?") using named exemplars from `items` and optional parent `galleryItems`, and
    /// 2) `unknownClusters` ("Detected people to name in batch") even when zero faces have been named yet.
    public static func analyze(
        items: [MediaMetadataSummary],
        galleryItems: [MediaMetadataSummary] = [],
        indexDB: VersoIndexDB = .shared,
        engine: FaceEmbeddingEngine = .shared,
        indexMissing: Bool = true
    ) async -> PeopleAnalysisDTO {
        let localPhotos = items.filter { $0.mediaKind == .photo && !$0.isCloudEvicted }
        guard !localPhotos.isEmpty else {
            return PeopleAnalysisDTO(
                engineName: engine.activeModelID,
                isBiometricModelLoaded: engine.isBiometricCoreMLLoaded,
                indexedPhotoCount: 0,
                totalLocalPhotoCount: 0,
                knownSuggestions: [],
                unknownClusters: []
            )
        }

        let targetPaths = Set(localPhotos.map(\.filePath))
        let extraGalleryPhotos = galleryItems.filter {
            $0.mediaKind == .photo && !$0.isCloudEvicted && !targetPaths.contains($0.filePath)
        }
        let lookupPaths = localPhotos.map(\.filePath) + extraGalleryPhotos.map(\.filePath)
        let activeModel = engine.activeModelID
        let existingMedia = indexDB.lookupMedia(forPaths: lookupPaths)
        var existingFaces = indexDB.lookupFaces(forPaths: lookupPaths, expectedModel: activeModel)

        if indexMissing {
            let needsIndexing = localPhotos.filter { photo in
                guard let row = existingMedia[photo.filePath] else { return true }
                if row.fileSize != photo.fileSizeBytes || row.mtimeMs != photo.modifiedAtUnixMs {
                    return true
                }
                let allStoredFaces = indexDB.lookupFaces(forPaths: [photo.filePath])[photo.filePath] ?? []
                if !allStoredFaces.isEmpty && allStoredFaces.contains(where: { $0.embeddingModel != activeModel }) {
                    return true
                }
                return false
            }

            if !needsIndexing.isEmpty {
                let maxConcurrency = 2
                var batchBuffer: [(media: IndexedMediaRow, faces: [IndexedFaceRow])] = []
                batchBuffer.reserveCapacity(min(24, needsIndexing.count))

                await withTaskGroup(of: (IndexedMediaRow, [IndexedFaceRow]).self) { group in
                    var iterator = needsIndexing.makeIterator()
                    var active = 0

                    while active < maxConcurrency, let nextPhoto = iterator.next() {
                        active += 1
                        let prev = existingMedia[nextPhoto.filePath]
                        let isUnmodified = prev?.fileSize == nextPhoto.fileSizeBytes && prev?.mtimeMs == nextPhoto.modifiedAtUnixMs
                        group.addTask {
                            let (faces, rot) = engine.extractFaces(inFilePath: nextPhoto.filePath)
                            let mediaRow = IndexedMediaRow(
                                filePath: nextPhoto.filePath,
                                fileSize: nextPhoto.fileSizeBytes,
                                mtimeMs: nextPhoto.modifiedAtUnixMs,
                                dhash: isUnmodified ? prev?.dhash : nil,
                                suggestedRotationDeg: rot,
                                ocrDateISO: isUnmodified ? prev?.ocrDateISO : nil,
                                ocrDateRaw: isUnmodified ? prev?.ocrDateRaw : nil,
                                ocrText: isUnmodified ? prev?.ocrText : nil,
                                sceneTags: isUnmodified ? (prev?.sceneTags ?? []) : []
                            )
                            return (mediaRow, faces)
                        }
                    }

                    while let (mediaRow, faces) = await group.next() {
                        active -= 1
                        batchBuffer.append((media: mediaRow, faces: faces))
                        existingFaces[mediaRow.filePath] = faces

                        if batchBuffer.count >= 16 {
                            indexDB.upsertPhotoBatch(batchBuffer)
                            batchBuffer.removeAll(keepingCapacity: true)
                        }

                        if let nextPhoto = iterator.next() {
                            active += 1
                            let prev = existingMedia[nextPhoto.filePath]
                            let isUnmodified = prev?.fileSize == nextPhoto.fileSizeBytes && prev?.mtimeMs == nextPhoto.modifiedAtUnixMs
                            group.addTask {
                                let (nextFaces, rot) = engine.extractFaces(inFilePath: nextPhoto.filePath)
                                let nextMedia = IndexedMediaRow(
                                    filePath: nextPhoto.filePath,
                                    fileSize: nextPhoto.fileSizeBytes,
                                    mtimeMs: nextPhoto.modifiedAtUnixMs,
                                    dhash: isUnmodified ? prev?.dhash : nil,
                                    suggestedRotationDeg: rot,
                                    ocrDateISO: isUnmodified ? prev?.ocrDateISO : nil,
                                    ocrDateRaw: isUnmodified ? prev?.ocrDateRaw : nil,
                                    ocrText: isUnmodified ? prev?.ocrText : nil,
                                    sceneTags: isUnmodified ? (prev?.sceneTags ?? []) : []
                                )
                                return (nextMedia, nextFaces)
                            }
                        }
                    }
                }

                if !batchBuffer.isEmpty {
                    indexDB.upsertPhotoBatch(batchBuffer)
                }
            }
        }

        var mediaDHashesByPath: [String: UInt64] = [:]
        mediaDHashesByPath.reserveCapacity(existingMedia.count)
        for (path, row) in existingMedia {
            if let dhash = row.dhash {
                mediaDHashesByPath[path] = dhash
            }
        }

        return clusterIndexedFaces(
            localPhotos: localPhotos,
            galleryPhotos: extraGalleryPhotos,
            facesByPath: existingFaces,
            dismissedKeys: indexDB.loadDismissedKeys(),
            activeModelID: activeModel,
            isBiometricLoaded: engine.isBiometricCoreMLLoaded,
            mediaDHashesByPath: mediaDHashesByPath
        )
    }

    /// Pure deterministic clustering over pre-extracted `IndexedFaceRow` embeddings (directly unit-testable on any vectors).
    public static func clusterIndexedFaces(
        localPhotos: [MediaMetadataSummary],
        galleryPhotos: [MediaMetadataSummary] = [],
        facesByPath: [String: [IndexedFaceRow]],
        dismissedKeys: Set<String>,
        activeModelID: String,
        isBiometricLoaded: Bool,
        mediaDHashesByPath: [String: UInt64] = [:]
    ) -> PeopleAnalysisDTO {
        let isBiometric = activeModelID == FaceEmbeddingEngine.arcFaceModelID
        let knownMatchThreshold: Float = isBiometric ? 0.48 : 0.68
        let clusterAvgThreshold: Float = isBiometric ? 0.50 : 0.72
        let clusterMinThreshold: Float = isBiometric ? 0.40 : 0.64

        // 1. Separate already-named exemplars (from both active scope and optional parent gallery) from unnamed detected faces
        var namedVectorsByPersonKey: [String: (displayName: String, vectors: [[Float]])] = [:]
        var unnamedCandidates: [CandidateFace] = []
        var alreadyNamedPeopleByPath: [String: Set<String>] = [:]
        var indexedInScopeCount = 0

        for photo in galleryPhotos {
            let namedMetaFaces = photo.faceRegions.filter {
                !$0.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            }
            guard !namedMetaFaces.isEmpty else { continue }
            for row in facesByPath[photo.filePath] ?? [] {
                let region = row.asFaceRegion
                if let matchedNamed = namedMetaFaces.first(where: { existing in
                    FaceDetector.regionsOverlap(existing, region)
                }) {
                    let cleanName = matchedNamed.name.trimmingCharacters(in: .whitespacesAndNewlines)
                    let key = cleanName.lowercased()
                    if var entry = namedVectorsByPersonKey[key] {
                        entry.vectors.append(row.embedding)
                        namedVectorsByPersonKey[key] = entry
                    } else {
                        namedVectorsByPersonKey[key] = (displayName: cleanName, vectors: [row.embedding])
                    }
                }
            }
        }

        for photo in localPhotos {
            if facesByPath[photo.filePath] != nil {
                indexedInScopeCount += 1
            }
            let metadataFaces = photo.faceRegions
            let namedMetaFaces = metadataFaces.filter {
                !$0.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            }

            var photoNamedSet = Set<String>()
            for nf in namedMetaFaces {
                photoNamedSet.insert(nf.name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())
            }
            for kw in photo.people {
                let clean = kw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
                if !clean.isEmpty { photoNamedSet.insert(clean) }
            }
            alreadyNamedPeopleByPath[photo.filePath] = photoNamedSet

            let detectedRows = facesByPath[photo.filePath] ?? []
            for row in detectedRows {
                let region = row.asFaceRegion
                if let matchedNamed = namedMetaFaces.first(where: { existing in
                    FaceDetector.regionsOverlap(existing, region)
                }) {
                    let cleanName = matchedNamed.name.trimmingCharacters(in: .whitespacesAndNewlines)
                    let key = cleanName.lowercased()
                    if var entry = namedVectorsByPersonKey[key] {
                        entry.vectors.append(row.embedding)
                        namedVectorsByPersonKey[key] = entry
                    } else {
                        namedVectorsByPersonKey[key] = (displayName: cleanName, vectors: [row.embedding])
                    }
                } else {
                    let cDismiss = makeClusterDismissKey(filePath: row.filePath, x: row.x, y: row.y)
                    if !dismissedKeys.contains(cDismiss) {
                        unnamedCandidates.append(
                            CandidateFace(
                                row: row,
                                item: photo,
                                clusterDismissKey: cDismiss
                            )
                        )
                    }
                }
            }
        }

        // Precompute L2-normalized centroids for each known person
        var knownGallery: [(key: String, displayName: String, centroid: [Float], exemplars: [[Float]])] = []
        for (key, value) in namedVectorsByPersonKey {
            let centroid = FaceEmbeddingEngine.computeCentroid(value.vectors)
            if !centroid.isEmpty {
                let cappedExemplars = Array(value.vectors.prefix(8))
                knownGallery.append((key: key, displayName: value.displayName, centroid: centroid, exemplars: cappedExemplars))
            }
        }

        // 2. Match unnamed faces against known gallery ("Is this also Papa?")
        var knownSuggestionPairs: [(suggestion: FaceSuggestion, candidate: CandidateFace)] = []
        var remainingForClustering: [CandidateFace] = []

        for cand in unnamedCandidates {
            if knownGallery.isEmpty {
                remainingForClustering.append(cand)
                continue
            }

            let photoPeople = alreadyNamedPeopleByPath[cand.row.filePath] ?? []
            var bestMatch: (displayName: String, score: Float, dismissKey: String)?

            for person in knownGallery {
                if photoPeople.contains(person.key) {
                    continue
                }
                let dKey = makeKnownDismissKey(
                    filePath: cand.row.filePath,
                    x: cand.row.x,
                    y: cand.row.y,
                    personName: person.displayName
                )
                if dismissedKeys.contains(dKey) {
                    continue
                }

                var score = FaceEmbeddingEngine.cosineSimilarity(cand.row.embedding, person.centroid)
                for ex in person.exemplars {
                    let s = FaceEmbeddingEngine.cosineSimilarity(cand.row.embedding, ex)
                    if s > score { score = s }
                }

                if score >= knownMatchThreshold {
                    if let current = bestMatch {
                        if score > current.score {
                            bestMatch = (person.displayName, score, dKey)
                        }
                    } else {
                        bestMatch = (person.displayName, score, dKey)
                    }
                }
            }

            if let winner = bestMatch {
                var region = cand.row.asFaceRegion
                region.name = winner.displayName
                let confidence = Self.cosineToConfidencePct(winner.score, floor: knownMatchThreshold)
                knownSuggestionPairs.append((
                    suggestion: FaceSuggestion(
                        id: cand.row.faceKey,
                        dismissKey: winner.dismissKey,
                        filePath: cand.row.filePath,
                        filename: cand.item.filename,
                        relativeFolder: cand.item.relativeFolder,
                        modifiedAtUnixMs: cand.item.modifiedAtUnixMs,
                        faceRegion: region,
                        suggestedName: winner.displayName,
                        confidence: confidence
                    ),
                    candidate: cand
                ))
            } else {
                remainingForClustering.append(cand)
            }
        }

        // Tag visual duplicate photos within each known-person suggestion group
        var indicesBySuggestedName: [String: [Int]] = [:]
        for (idx, pair) in knownSuggestionPairs.enumerated() {
            indicesBySuggestedName[pair.suggestion.suggestedName, default: []].append(idx)
        }
        for (_, groupIndices) in indicesBySuggestedName where groupIndices.count >= 2 {
            let groupCandidates = groupIndices.map { knownSuggestionPairs[$0].candidate }
            let dupMap = Self.computeVisualDuplicateGroupIDs(
                candidates: groupCandidates,
                mediaDHashesByPath: mediaDHashesByPath
            )
            for (localIdx, globalIdx) in groupIndices.enumerated() {
                knownSuggestionPairs[globalIdx].suggestion.visualDuplicateGroupID = dupMap[localIdx]
            }
        }

        var knownSuggestions = knownSuggestionPairs.map(\.suggestion)
        knownSuggestions.sort { lhs, rhs in
            if lhs.suggestedName != rhs.suggestedName {
                return lhs.suggestedName.localizedStandardCompare(rhs.suggestedName) == .orderedAscending
            }
            if lhs.confidence != rhs.confidence {
                return lhs.confidence > rhs.confidence
            }
            return Self.isPreferredRepresentative(
                lhsFilename: lhs.filename,
                lhsRelativeFolder: lhs.relativeFolder,
                lhsFilePath: lhs.filePath,
                rhsFilename: rhs.filename,
                rhsRelativeFolder: rhs.relativeFolder,
                rhsFilePath: rhs.filePath
            )
        }

        // 3. Unsupervised average-linkage agglomerative clustering with same-photo cannot-link constraint
        let n = remainingForClustering.count
        var unknownClusters: [UnknownFaceClusterDTO] = []

        if n > 0 {
            // Cap pairwise matrix to 1,200 faces per scope to guarantee < 25 ms clustering time
            let capped = Array(remainingForClustering.prefix(1200))
            let m = capped.count
            var simMatrix = [Float](repeating: -1.0, count: m * m)
            for i in 0..<m {
                simMatrix[i * m + i] = 1.0
                for j in (i + 1)..<m {
                    let s = FaceEmbeddingEngine.cosineSimilarity(capped[i].row.embedding, capped[j].row.embedding)
                    simMatrix[i * m + j] = s
                    simMatrix[j * m + i] = s
                }
            }

            var clusters: [[Int]] = (0..<m).map { [$0] }
            var clusterPhotoPaths: [Set<String>] = (0..<m).map { [capped[$0].row.filePath] }

            while clusters.count > 1 {
                var bestPair: (a: Int, b: Int, avgSim: Float)?

                for a in 0..<clusters.count {
                    for b in (a + 1)..<clusters.count {
                        // Same-photo disjointness constraint: two faces in the exact same photo cannot belong to the same person
                        if !clusterPhotoPaths[a].isDisjoint(with: clusterPhotoPaths[b]) {
                            continue
                        }

                        var sumSim: Float = 0
                        var minSim: Float = 1.0
                        let membersA = clusters[a]
                        let membersB = clusters[b]

                        outerLoop: for idxA in membersA {
                            for idxB in membersB {
                                let s = simMatrix[idxA * m + idxB]
                                if s < clusterMinThreshold {
                                    minSim = s
                                    break outerLoop
                                }
                                if s < minSim { minSim = s }
                                sumSim += s
                            }
                        }

                        guard minSim >= clusterMinThreshold else { continue }
                        let avgSim = sumSim / Float(membersA.count * membersB.count)
                        guard avgSim >= clusterAvgThreshold else { continue }

                        if let currentBest = bestPair {
                            if avgSim > currentBest.avgSim {
                                bestPair = (a, b, avgSim)
                            }
                        } else {
                            bestPair = (a, b, avgSim)
                        }
                    }
                }

                guard let merge = bestPair else { break }
                clusters[merge.a].append(contentsOf: clusters[merge.b])
                clusterPhotoPaths[merge.a].formUnion(clusterPhotoPaths[merge.b])
                clusters.remove(at: merge.b)
                clusterPhotoPaths.remove(at: merge.b)
            }

            let includeSingletons = m <= 24

            for memberIndices in clusters {
                if memberIndices.count < 2 && !includeSingletons {
                    continue
                }

                let vectors = memberIndices.map { capped[$0].row.embedding }
                let centroid = FaceEmbeddingEngine.computeCentroid(vectors)

                let scoredMembers: [(idx: Int, sim: Float, pct: Int)] = memberIndices.map { idx in
                    let sim = centroid.isEmpty
                        ? 1.0
                        : FaceEmbeddingEngine.cosineSimilarity(capped[idx].row.embedding, centroid)
                    let pct = memberIndices.count == 1
                        ? 95
                        : Self.cosineToConfidencePct(sim, floor: clusterMinThreshold)
                    return (idx, sim, pct)
                }.sorted { lhs, rhs in
                    if lhs.pct != rhs.pct {
                        return lhs.pct > rhs.pct
                    }
                    if abs(lhs.sim - rhs.sim) > 0.005 {
                        return lhs.sim > rhs.sim
                    }
                    let cL = capped[lhs.idx]
                    let cR = capped[rhs.idx]
                    return Self.isPreferredRepresentative(
                        lhsFilename: cL.item.filename,
                        lhsRelativeFolder: cL.item.relativeFolder,
                        lhsFilePath: cL.row.filePath,
                        rhsFilename: cR.item.filename,
                        rhsRelativeFolder: cR.item.relativeFolder,
                        rhsFilePath: cR.row.filePath
                    )
                }

                let clusterCandidates = scoredMembers.map { capped[$0.idx] }
                let dupGroupByLocalIdx = Self.computeVisualDuplicateGroupIDs(
                    candidates: clusterCandidates,
                    mediaDHashesByPath: mediaDHashesByPath
                )

                let faceDTOs: [ClusteredFaceItemDTO] = scoredMembers.enumerated().map { (localIdx, entry) in
                    let c = capped[entry.idx]
                    return ClusteredFaceItemDTO(
                        id: c.row.faceKey,
                        dismissKey: c.clusterDismissKey,
                        filePath: c.row.filePath,
                        filename: c.item.filename,
                        relativeFolder: c.item.relativeFolder,
                        modifiedAtUnixMs: c.item.modifiedAtUnixMs,
                        faceRegion: c.row.asFaceRegion,
                        similarityPct: entry.pct,
                        visualDuplicateGroupID: dupGroupByLocalIdx[localIdx]
                    )
                }

                guard let lead = faceDTOs.first else { continue }
                let avgPct = faceDTOs.reduce(0) { $0 + $1.similarityPct } / max(1, faceDTOs.count)
                let distinctCount = Set(faceDTOs.map(\.filePath)).count

                unknownClusters.append(
                    UnknownFaceClusterDTO(
                        clusterID: "cluster-\(lead.id)",
                        faces: faceDTOs,
                        distinctPhotoCount: distinctCount,
                        averageSimilarityPct: avgPct
                    )
                )
            }

            unknownClusters.sort { lhs, rhs in
                if lhs.faces.count != rhs.faces.count {
                    return lhs.faces.count > rhs.faces.count
                }
                return lhs.averageSimilarityPct > rhs.averageSimilarityPct
            }
        }

        return PeopleAnalysisDTO(
            engineName: activeModelID,
            isBiometricModelLoaded: isBiometricLoaded,
            indexedPhotoCount: indexedInScopeCount,
            totalLocalPhotoCount: localPhotos.count,
            knownSuggestions: knownSuggestions,
            unknownClusters: unknownClusters
        )
    }

    private static func cosineToConfidencePct(_ cosine: Float, floor: Float) -> Int {
        let span = max(0.05, 0.88 - floor)
        let normalized = Double(max(0.0, min(1.0, (cosine - floor) / span)))
        return max(60, min(99, Int((60.0 + normalized * 39.0).rounded())))
    }

    private static func isLikelyCopyPath(filename: String, relativeFolder: String) -> Bool {
        let combined = "\(relativeFolder)/\(filename)".lowercased()
        let tokens = combined.split { !$0.isLetter && !$0.isNumber }
        return tokens.contains("copy") || tokens.contains("copie")
    }

    private static func folderDepth(_ relativeFolder: String) -> Int {
        relativeFolder.split(separator: "/").filter { !$0.isEmpty }.count
    }

    private static func isPreferredRepresentative(
        lhsFilename: String,
        lhsRelativeFolder: String,
        lhsFilePath: String,
        rhsFilename: String,
        rhsRelativeFolder: String,
        rhsFilePath: String
    ) -> Bool {
        let lhsCopy = isLikelyCopyPath(filename: lhsFilename, relativeFolder: lhsRelativeFolder)
        let rhsCopy = isLikelyCopyPath(filename: rhsFilename, relativeFolder: rhsRelativeFolder)
        if lhsCopy != rhsCopy {
            return !lhsCopy
        }
        let lhsDepth = folderDepth(lhsRelativeFolder)
        let rhsDepth = folderDepth(rhsRelativeFolder)
        if lhsDepth != rhsDepth {
            return lhsDepth < rhsDepth
        }
        if lhsFilePath.count != rhsFilePath.count {
            return lhsFilePath.count < rhsFilePath.count
        }
        return lhsFilePath.localizedStandardCompare(rhsFilePath) == .orderedAscending
    }

    /// Groups faces inside a single cluster/suggestion list whose underlying photos are visual duplicates
    /// (perceptual dHash Hamming distance <= 5, or identical crop/embedding fallback when dHash is not yet indexed).
    private static func computeVisualDuplicateGroupIDs(
        candidates: [CandidateFace],
        mediaDHashesByPath: [String: UInt64],
        maxHammingDistance: Int = 5
    ) -> [Int: String] {
        let count = candidates.count
        guard count >= 2 else { return [:] }

        var parent = Array(0..<count)
        func find(_ x: Int) -> Int {
            var cur = x
            while parent[cur] != cur {
                parent[cur] = parent[parent[cur]]
                cur = parent[cur]
            }
            return cur
        }
        func union(_ a: Int, _ b: Int) {
            let ra = find(a)
            let rb = find(b)
            if ra != rb {
                parent[rb] = ra
            }
        }

        for i in 0..<count {
            let ci = candidates[i]
            let hi = mediaDHashesByPath[ci.row.filePath]
            for j in (i + 1)..<count {
                let cj = candidates[j]
                if ci.row.filePath == cj.row.filePath { continue }
                let hj = mediaDHashesByPath[cj.row.filePath]
                if let a = hi, let b = hj {
                    if (a ^ b).nonzeroBitCount <= maxHammingDistance {
                        union(i, j)
                    }
                } else {
                    let sameBbox =
                        abs(ci.row.x - cj.row.x) <= 0.005
                        && abs(ci.row.y - cj.row.y) <= 0.005
                        && abs(ci.row.width - cj.row.width) <= 0.005
                        && abs(ci.row.height - cj.row.height) <= 0.005
                    if sameBbox && FaceEmbeddingEngine.cosineSimilarity(ci.row.embedding, cj.row.embedding) >= 0.995 {
                        union(i, j)
                    }
                }
            }
        }

        var buckets: [Int: [Int]] = [:]
        for idx in 0..<count {
            buckets[find(idx), default: []].append(idx)
        }

        var result: [Int: String] = [:]
        for (_, members) in buckets where members.count >= 2 {
            let primaryIdx = members.min { lhs, rhs in
                let cL = candidates[lhs]
                let cR = candidates[rhs]
                return isPreferredRepresentative(
                    lhsFilename: cL.item.filename,
                    lhsRelativeFolder: cL.item.relativeFolder,
                    lhsFilePath: cL.row.filePath,
                    rhsFilename: cR.item.filename,
                    rhsRelativeFolder: cR.item.relativeFolder,
                    rhsFilePath: cR.row.filePath
                )
            } ?? members[0]
            let groupID = "vdup-\(candidates[primaryIdx].row.filePath)"
            for m in members {
                result[m] = groupID
            }
        }
        return result
    }
}
