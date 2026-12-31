import Foundation
import ImageIO
import Vision

// The picture print of Apple Vision for each picture of a list. The macOS app has the same reading.
// swiftc -O vision_print.swift -o vision_print && ./vision_print list.txt out.f32
let paths = try String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8).split(separator: "\n").map(String.init)
var out = Data()
for path in paths {
    try autoreleasepool {
        let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil)!
        let picture = CGImageSourceCreateImageAtIndex(source, 0, nil)!
        let request = VNGenerateImageFeaturePrintRequest()
        request.revision = VNGenerateImageFeaturePrintRequestRevision2
        try VNImageRequestHandler(cgImage: picture).perform([request])
        out.append(request.results!.first!.data)
    }
}
try out.write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
print("READ", paths.count, "bytes for each", out.count / max(1, paths.count))
