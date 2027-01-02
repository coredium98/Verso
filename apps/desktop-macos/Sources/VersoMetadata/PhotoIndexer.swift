import CoreGraphics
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

    /// The slowest photos take a few seconds.
    private static let patience = DispatchTimeInterval.seconds(90)

    typealias Study = @Sendable (MediaMetadataSummary, _ isOutdated: Bool, SharedCore) throws -> Void

    private let core: SharedCore
    private let patience: DispatchTimeInterval
    private let study: Study

    public init(core: SharedCore) {
        self.init(core: core, patience: Self.patience, study: Self.study)
    }

    init(core: SharedCore, patience: DispatchTimeInterval, study: @escaping Study) {
        self.core = core
        self.patience = patience
        self.study = study
    }

    /// Loading the model takes time: read it away from the main actor.
    public static var model: String { FaceEmbeddingEngine.shared.activeModelID }

    /// Analyzes the new and changed photos of `photos`. `rest` runs before each one. A cancelled pass
    /// keeps what is done. When Vision stops answering, the pass ends and the other photos wait for the
    /// next one.
    public func run(
        _ photos: [MediaMetadataSummary],
        rest: @escaping @Sendable () async -> Void = {},
        onProgress: @Sendable (Progress) async -> Void = { _ in }
    ) async throws {
        let local = photos.filter { $0.mediaKind == .photo && !$0.isCloudEvicted }
        let outdated = Set(try core.outdatedPhotos(local.map(PhotoStamp.init), model: Self.model))
        // An earlier version of Verso did the rest of the analysis.
        let paths = local.map(\.filePath)
        let unfinished = Set(
            try core.photosWithoutLook(paths)
                + core.photosWithoutSetting(paths)
                + core.photosWithoutText(paths)
        )
        let pending = local.filter { outdated.contains($0.filePath) || unfinished.contains($0.filePath) }
        var processed = local.count - pending.count

        func report(_ filename: String?) async {
            await onProgress(
                Progress(processedCount: processed, totalCount: local.count, filename: filename)
            )
        }
        await report(pending.first?.filename)

        try await withThrowingTaskGroup(of: String?.self) { [core, patience, study] group in
            var remaining = pending.makeIterator()
            var isAnswering = true
            func analyzeNext() {
                guard isAnswering, !Task.isCancelled, let photo = remaining.next() else { return }
                let isOutdated = outdated.contains(photo.filePath)
                group.addTask {
                    await rest()
                    guard !Task.isCancelled else { return photo.filename }
                    let answer = try await BlockingWork.run(within: patience) {
                        try study(photo, isOutdated, core)
                    }
                    return answer.map { photo.filename }
                }
            }

            for _ in 0..<Self.concurrentPhotos {
                analyzeNext()
            }
            while let answer = try await group.next() {
                guard let filename = answer else {
                    isAnswering = false
                    continue
                }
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
        // Each of these steps is skipped when an earlier pass did it.
        if try !core.photosWithoutLook([photo.filePath]).isEmpty {
            try core.studyLook(of: photo.filePath)
        }
        if try !core.photosWithoutSetting([photo.filePath]).isEmpty {
            try core.saveSetting(SettingReader.read(photo.filePath), of: photo.filePath)
        }
        if try !core.photosWithoutText([photo.filePath]).isEmpty {
            // A photo that cannot be read has no text, and is not tried again.
            let lines = autoreleasepool { decode(photo).map(ScanIntelligenceEngine.textLines) }
            try core.saveTextLines(lines ?? [], of: photo.filePath)
        }
    }

    private static func decode(_ photo: MediaMetadataSummary) -> CGImage? {
        FaceDetector.decodeUprightCGImage(inFilePath: photo.filePath, maxPixelSize: 1280)
    }

    /// Decodes the picture only once. `nil` when it cannot be read.
    private static func analyze(_ photo: MediaMetadataSummary) -> PhotoAnalysis? {
        autoreleasepool {
            guard let image = decode(photo) else { return nil }
            let (faces, faceRotation) = FaceEmbeddingEngine.shared.extractFaces(in: image)
            let scan = ScanIntelligenceEngine.scan(image, hasFaces: !faces.isEmpty, faceRotationDeg: faceRotation)
            return PhotoAnalysis(photo: PhotoStamp(photo), scan: scan, faces: faces)
        }
    }
}
