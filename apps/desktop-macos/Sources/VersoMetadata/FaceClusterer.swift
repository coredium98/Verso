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
            let clusters = PhotoGrouping.similarFaces(
                embeddings: remainingForClustering.map(\.row.embedding),
                photoPaths: remainingForClustering.map(\.row.filePath),
                minimumAverage: clusterAvgThreshold,
                minimumSimilarity: clusterMinThreshold
            )

            let includeSingletons = n <= 24

            for memberIndices in clusters {
                if memberIndices.count < 2 && !includeSingletons {
                    continue
                }

                let vectors = memberIndices.map { remainingForClustering[$0].row.embedding }
                let centroid = FaceEmbeddingEngine.computeCentroid(vectors)

                let scoredMembers: [(idx: Int, sim: Float, pct: Int)] = memberIndices.map { idx in
                    let sim = centroid.isEmpty
                        ? 1.0
                        : FaceEmbeddingEngine.cosineSimilarity(remainingForClustering[idx].row.embedding, centroid)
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
                    let cL = remainingForClustering[lhs.idx]
                    let cR = remainingForClustering[rhs.idx]
                    return Self.isPreferredRepresentative(
                        lhsFilename: cL.item.filename,
                        lhsRelativeFolder: cL.item.relativeFolder,
                        lhsFilePath: cL.row.filePath,
                        rhsFilename: cR.item.filename,
                        rhsRelativeFolder: cR.item.relativeFolder,
                        rhsFilePath: cR.row.filePath
                    )
                }

                let clusterCandidates = scoredMembers.map { remainingForClustering[$0.idx] }
                let dupGroupByLocalIdx = Self.computeVisualDuplicateGroupIDs(
                    candidates: clusterCandidates,
                    mediaDHashesByPath: mediaDHashesByPath
                )

                let faceDTOs: [ClusteredFaceItemDTO] = scoredMembers.enumerated().map { (localIdx, entry) in
                    let c = remainingForClustering[entry.idx]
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

        // Photos with a hash are grouped by photo. The others are compared by face position.
        var groupOf = Array(0..<count)
        var hashed: [(face: Int, hash: UInt64)] = []
        var firstFace: [String: Int] = [:]
        for (index, candidate) in candidates.enumerated() {
            guard let hash = mediaDHashesByPath[candidate.row.filePath] else { continue }
            if let known = firstFace[candidate.row.filePath] {
                groupOf[index] = known
            } else {
                firstFace[candidate.row.filePath] = index
                hashed.append((index, hash))
            }
        }
        for group in PhotoGrouping.similarHashes(hashed.map(\.hash), maxDistance: maxHammingDistance) {
            let faces = Set(group.members.map { hashed[$0].face })
            let first = hashed[group.members[0]].face
            for index in groupOf.indices where faces.contains(groupOf[index]) {
                groupOf[index] = first
            }
        }
        for i in 0..<count where mediaDHashesByPath[candidates[i].row.filePath] == nil {
            let row = candidates[i].row
            for j in 0..<count {
                let other = candidates[j].row
                let samePlace = abs(row.x - other.x) <= 0.005
                    && abs(row.y - other.y) <= 0.005
                    && abs(row.width - other.width) <= 0.005
                    && abs(row.height - other.height) <= 0.005
                guard row.filePath != other.filePath, samePlace,
                      FaceEmbeddingEngine.cosineSimilarity(row.embedding, other.embedding) >= 0.995 else { continue }
                let (from, to) = (groupOf[j], groupOf[i])
                for index in groupOf.indices where groupOf[index] == from {
                    groupOf[index] = to
                }
            }
        }

        var buckets: [Int: [Int]] = [:]
        for index in 0..<count {
            buckets[groupOf[index], default: []].append(index)
        }

        var result: [Int: String] = [:]
        for members in buckets.values where Set(members.map { candidates[$0].row.filePath }).count >= 2 {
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
