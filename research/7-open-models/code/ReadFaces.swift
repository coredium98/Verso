import CoreGraphics
import Foundation
import ImageIO
import Testing
import Vision
@testable import VersoMetadata

/// Reads faces the way the Mac app does. Copy it to the tests of the app.
///
/// FACES_IN has one path on each line. FACES_OUT gets one line for each face: the place of the photo
/// in the list, the box, then the numbers of ArcFace and those of the picture print of Vision.
/// With FACES_READY=1 the pictures are faces already straightened, and only ArcFace reads them.
struct ReadFaces {
    @Test(.enabled(if: ProcessInfo.processInfo.environment["FACES_IN"] != nil), .timeLimit(.minutes(30)))
    func read() throws {
        let environment = ProcessInfo.processInfo.environment
        let paths = try String(contentsOfFile: environment["FACES_IN"]!, encoding: .utf8).split(separator: "\n").map(String.init)
        let arcFace = FaceEmbeddingEngine.shared
        let print_ = FaceEmbeddingEngine(customModelURL: URL(fileURLWithPath: "/no-model"))
        #expect(arcFace.isBiometricCoreMLLoaded && !print_.isBiometricCoreMLLoaded)
        var out = Data()
        func write(_ values: [Float]) { values.withUnsafeBufferPointer { out.append(Data(buffer: $0)) } }
        var time = Duration.zero, faces = 0
        let clock = ContinuousClock()
        for (number, path) in paths.enumerated() {
            try autoreleasepool {
                guard let picture = FaceDetector.decodeUprightCGImage(inFilePath: path, maxPixelSize: 1280) else { return }
                if environment["FACES_READY"] == "1" {
                    write([Float(number)] + (arcFace.computeEmbedding(forAligned112Face: picture) ?? []))
                    return
                }
                let start = clock.now
                let request = VNDetectFaceLandmarksRequest()
                try VNImageRequestHandler(cgImage: picture, orientation: .up).perform([request])
                for face in request.results ?? [] {
                    guard let straight = FaceEmbeddingEngine.alignFace112(cgImage: picture, observation: face),
                          let first = arcFace.computeEmbedding(forAligned112Face: straight) else { continue }
                    time += clock.now - start
                    let second = print_.computeEmbedding(forAligned112Face: straight) ?? []
                    let box = face.boundingBox, w = CGFloat(picture.width), h = CGFloat(picture.height)
                    write([Float(number), Float(box.minX * w), Float((1 - box.maxY) * h), Float(box.width * w), Float(box.height * h)])
                    write(first)
                    write(second)
                    faces += 1
                }
            }
        }
        try out.write(to: URL(fileURLWithPath: environment["FACES_OUT"]!))
        print("READ", paths.count, "photos", faces, "faces", time)
    }
}
