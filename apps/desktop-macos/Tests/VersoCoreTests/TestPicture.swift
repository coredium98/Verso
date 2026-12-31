import CoreGraphics
import CoreText
import Foundation
import ImageIO

/// Pictures drawn for the tests.
enum TestPicture {
    static func plain(red: CGFloat, green: CGFloat, blue: CGFloat) -> CGImage {
        draw(width: 256, height: 256) { context in
            context.setFillColor(red: red, green: green, blue: blue, alpha: 1)
            context.fill(CGRect(x: 0, y: 0, width: 256, height: 256))
        }
    }

    static func grid(cell: Int) -> CGImage {
        draw(width: 256, height: 256) { context in
            for y in stride(from: 0, to: 256, by: cell) {
                for x in stride(from: 0, to: 256, by: cell) {
                    let light: CGFloat = (x / cell + y / cell).isMultiple(of: 2) ? 0.95 : 0.1
                    context.setFillColor(gray: light, alpha: 1)
                    context.fill(CGRect(x: x, y: y, width: cell, height: cell))
                }
            }
        }
    }

    /// Eight vertical stripes, from dark to light.
    static func stripes(width: Int, reversed: Bool = false) -> CGImage {
        draw(width: width, height: width * 3 / 4) { context in
            let stripe = CGFloat(width) / 8
            for column in 0..<8 {
                let light = CGFloat(reversed ? 7 - column : column) / 7
                context.setFillColor(red: light, green: light * 0.8, blue: 1 - light, alpha: 1)
                let x = CGFloat(column) * stripe
                context.fill(CGRect(x: x, y: 0, width: stripe, height: CGFloat(width)))
            }
        }
    }

    /// A dark photo with an orange text in the corner, as cameras print the date.
    static func printed(_ text: String) -> CGImage {
        draw(width: 1200, height: 800) { context in
            context.setFillColor(red: 0.12, green: 0.2, blue: 0.16, alpha: 1)
            context.fill(CGRect(x: 0, y: 0, width: 1200, height: 800))
            let attributes: [CFString: Any] = [
                kCTFontAttributeName: CTFontCreateWithName("Menlo-Bold" as CFString, 44, nil),
                kCTForegroundColorAttributeName: CGColor(red: 1, green: 0.6, blue: 0.15, alpha: 1),
            ]
            let line = CFAttributedStringCreate(nil, text as CFString, attributes as CFDictionary)!
            context.textPosition = CGPoint(x: 860, y: 60)
            CTLineDraw(CTLineCreateWithAttributedString(line), context)
        }
    }

    /// The same picture, a quarter turn to the left.
    static func turned(_ image: CGImage) -> CGImage {
        draw(width: image.height, height: image.width) { context in
            context.translateBy(x: CGFloat(image.height), y: 0)
            context.rotate(by: .pi / 2)
            context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        }
    }

    static func resized(_ image: CGImage, to size: Int) -> CGImage {
        draw(width: size, height: size) { context in
            context.draw(image, in: CGRect(x: 0, y: 0, width: size, height: size))
        }
    }

    static func write(_ image: CGImage, to file: URL, type: String = "public.jpeg") throws {
        guard
            let destination = CGImageDestinationCreateWithURL(file as CFURL, type as CFString, 1, nil)
        else {
            throw CocoaError(.fileWriteUnknown)
        }
        CGImageDestinationAddImage(destination, image, nil)
        guard CGImageDestinationFinalize(destination) else {
            throw CocoaError(.fileWriteUnknown)
        }
    }

    static func differentBits(_ a: UInt64?, _ b: UInt64?) -> Int {
        guard let a, let b else { return 64 }
        return (a ^ b).nonzeroBitCount
    }

    private static func draw(width: Int, height: Int, _ content: (CGContext) -> Void) -> CGImage {
        let context = CGContext(
            data: nil,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        )!
        content(context)
        return context.makeImage()!
    }
}
