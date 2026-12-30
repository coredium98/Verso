// extract <folder of jpg> <out folder>: what Apple Vision sees in each photo, as float32 values.
// whole 768 | without people 768 | 3x3 tiles 9*768 | classes N | people 8 | person mask 64*64
import Vision
import CoreImage
import Foundation
let folder = URL(fileURLWithPath: CommandLine.arguments[1]), out = URL(fileURLWithPath: CommandLine.arguments[2])
try! FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
let context = CIContext(options: [.cacheIntermediates: false])
func vector(_ o: VNFeaturePrintObservation?) -> [Float] {
    guard let o, o.elementType == .float else { return [Float](repeating: 0, count: 768) }
    return o.data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
}
func printRequest(_ region: CGRect? = nil) -> VNGenerateImageFeaturePrintRequest {
    let r = VNGenerateImageFeaturePrintRequest(); r.revision = VNGenerateImageFeaturePrintRequestRevision2
    if let region { r.regionOfInterest = region }; return r
}
var names: [String]?
func one(_ file: URL) throws {
    guard let source = CGImageSourceCreateWithURL(file as CFURL, nil), let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 1024] as CFDictionary) else { return }
    let whole = printRequest(), classes = VNClassifyImageRequest(), humans = VNDetectHumanRectanglesRequest(), faces = VNDetectFaceRectanglesRequest(), people = VNGeneratePersonSegmentationRequest()
    humans.upperBodyOnly = true; people.qualityLevel = .balanced; people.outputPixelFormat = kCVPixelFormatType_OneComponent8
    let tiles = (0..<9).map { printRequest(CGRect(x: Double($0 % 3) / 3, y: Double($0 / 3) / 3, width: 1 / 3.0, height: 1 / 3.0)) }
    try VNImageRequestHandler(cgImage: image).perform([whole, classes, humans, faces, people] + tiles)
    let picture = CIImage(cgImage: image), size = picture.extent
    var small = [Float](repeating: 0, count: 64 * 64), background = vector(whole.results?.first)
    if let buffer = people.results?.first?.pixelBuffer {
        let raw = CIImage(cvPixelBuffer: buffer); let mask = raw.transformed(by: CGAffineTransform(scaleX: size.width / raw.extent.width, y: size.height / raw.extent.height))
        var bytes = [UInt8](repeating: 0, count: 64 * 64)
        let tiny = raw.transformed(by: CGAffineTransform(scaleX: 64 / raw.extent.width, y: 64 / raw.extent.height))
        context.render(tiny, toBitmap: &bytes, rowBytes: 64, bounds: CGRect(x: 0, y: 0, width: 64, height: 64), format: .R8, colorSpace: nil)
        small = bytes.map { Float($0) / 255 }
        let share = small.reduce(0, +) / 4096
        if share > 0.005 {
            let mean = picture.applyingFilter("CIAreaAverage", parameters: ["inputExtent": CIVector(cgRect: size)]).clampedToExtent().cropped(to: size)
            let wider = mask.applyingFilter("CIMorphologyMaximum", parameters: ["inputRadius": 12]).cropped(to: size)
            let hidden = mean.applyingFilter("CIBlendWithMask", parameters: ["inputBackgroundImage": picture, "inputMaskImage": wider])
            if let cg = context.createCGImage(hidden, from: size) { let r = printRequest(); try VNImageRequestHandler(cgImage: cg).perform([r]); background = vector(r.results?.first) }
        }
    }
    let h = (humans.results ?? []).filter { $0.confidence > 0.5 }.map { Float($0.boundingBox.width * $0.boundingBox.height) }
    let f = (faces.results ?? []).map { Float($0.boundingBox.height) }.sorted()
    let sorted = (classes.results ?? []).sorted { $0.identifier < $1.identifier }
    if names == nil { names = sorted.map(\.identifier) }
    let counts: [Float] = [Float(h.count), h.max() ?? 0, h.reduce(0, +), small.reduce(0, +) / 4096, Float(f.count), f.last ?? 0, f.isEmpty ? 0 : f[f.count / 2], Float(size.width / size.height)]
    let values = vector(whole.results?.first) + background + tiles.flatMap { vector($0.results?.first) } + sorted.map(\.confidence) + counts + small
    try values.withUnsafeBytes { Data($0) }.write(to: out.appendingPathComponent(file.deletingPathExtension().lastPathComponent + ".f32"))
}
for file in try! FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil).filter({ $0.pathExtension == "jpg" }).sorted(by: { $0.path < $1.path }) {
    if FileManager.default.fileExists(atPath: out.appendingPathComponent(file.deletingPathExtension().lastPathComponent + ".f32").path) { continue }
    autoreleasepool { do { try one(file) } catch { print("failed", file.lastPathComponent, error.localizedDescription) } }
}
if let names { try! names.joined(separator: "\n").write(to: out.deletingLastPathComponent().appendingPathComponent("classes.txt"), atomically: true, encoding: .utf8) }
