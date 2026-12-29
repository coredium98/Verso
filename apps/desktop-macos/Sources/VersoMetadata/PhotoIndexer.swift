import Foundation

/// Looks at the photos that changed, and stores what it sees in the shared core.
public struct PhotoIndexer: Sendable {
    public struct Progress: Sendable, Equatable {
        public let processedCount: Int
        public let totalCount: Int
        public let filename: String?
    }

    /// Two photos at a time leave the Mac responsive.
    private static let concurrentPhotos = 2

    private let core: SharedCore

    public init(core: SharedCore) {
        self.core = core
    }

    /// Loading the model takes time: read it away from the main actor.
    public static var model: String { FaceEmbeddingEngine.shared.activeModelID }

    /// Analyzes the new and changed photos of `photos`. A cancelled pass keeps what is done.
    public func run(
        _ photos: [MediaMetadataSummary],
        onProgress: @Sendable (Progress) async -> Void = { _ in }
    ) async throws {
        let local = photos.filter { $0.mediaKind == .photo && !$0.isCloudEvicted }
        let outdated = Set(try core.outdatedPhotos(local.map(PhotoStamp.init), model: Self.model))
        // An earlier version of Verso did the rest of the analysis.
        let withoutLook = Set(try core.photosWithoutLook(local.map(\.filePath)))
        let pending = local.filter { outdated.contains($0.filePath) || withoutLook.contains($0.filePath) }
        var processed = local.count - pending.count

        func report(_ filename: String?) async {
            await onProgress(
                Progress(processedCount: processed, totalCount: local.count, filename: filename)
            )
        }
        await report(pending.first?.filename)

        try await withThrowingTaskGroup(of: String.self) { [core] group in
            var remaining = pending.makeIterator()
            func analyzeNext() {
                guard !Task.isCancelled, let photo = remaining.next() else { return }
                let isOutdated = outdated.contains(photo.filePath)
                group.addTask {
                    guard !Task.isCancelled else { return photo.filename }
                    try await BlockingWork.run { try Self.study(photo, isOutdated: isOutdated, core: core) }
                    return photo.filename
                }
            }

            for _ in 0..<Self.concurrentPhotos {
                analyzeNext()
            }
            while let filename = try await group.next() {
                processed += 1
                if !Task.isCancelled {
                    await report(filename)
                }
                analyzeNext()
            }
        }
    }

    private static func study(
        _ photo: MediaMetadataSummary,
        isOutdated: Bool,
        core: SharedCore
    ) throws {
        if isOutdated {
            guard let analysis = analyze(photo) else { return }
            try core.saveAnalyses([analysis], model: model)
        }
        try core.studyLook(of: photo.filePath)
    }

    /// Decodes the picture only once. `nil` when it cannot be read.
    private static func analyze(_ photo: MediaMetadataSummary) -> PhotoAnalysis? {
        autoreleasepool {
            guard let image = FaceDetector.decodeUprightCGImage(
                inFilePath: photo.filePath,
                maxPixelSize: 1280
            ) else {
                return nil
            }
            let (faces, faceRotation) = FaceEmbeddingEngine.shared.extractFaces(in: image)
            let scan = ScanIntelligenceEngine.scan(image, faceRotationDeg: faceRotation)
            return PhotoAnalysis(photo: PhotoStamp(photo), scan: scan, faces: faces)
        }
    }
}
