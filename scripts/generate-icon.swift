import AppKit
import CoreGraphics
import Foundation

guard CommandLine.arguments.count > 1 else {
    fputs("Usage: generate-icon.swift <output.iconset>\n", stderr)
    exit(1)
}

let outputDir = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)

func drawIcon(pixelSize: Int) -> Data? {
    let size = CGFloat(pixelSize)
    guard let bitmap = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: pixelSize,
        pixelsHigh: pixelSize,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    ) else {
        return nil
    }

    NSGraphicsContext.saveGraphicsState()
    guard let nsContext = NSGraphicsContext(bitmapImageRep: bitmap) else {
        NSGraphicsContext.restoreGraphicsState()
        return nil
    }
    NSGraphicsContext.current = nsContext
    let ctx = nsContext.cgContext

    let inset = size * 0.08
    let cardRect = CGRect(x: inset, y: inset, width: size - inset * 2, height: size - inset * 2)
    let cornerRadius = cardRect.width * 0.225

    // Obsidian darkroom base (#0D0D0D)
    let outerPath = CGPath(roundedRect: cardRect, cornerWidth: cornerRadius, cornerHeight: cornerRadius, transform: nil)
    ctx.addPath(outerPath)
    ctx.setFillColor(CGColor(srgbRed: 0.051, green: 0.051, blue: 0.051, alpha: 1.0))
    ctx.fillPath()

    // Safelight radial glow (#FF2D78 -> transparent)
    ctx.saveGState()
    ctx.addPath(outerPath)
    ctx.clip()
    let colors = [
        CGColor(srgbRed: 1.0, green: 0.176, blue: 0.471, alpha: 0.25),
        CGColor(srgbRed: 0.102, green: 0.039, blue: 0.071, alpha: 0.0)
    ] as CFArray
    if let gradient = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: colors, locations: [0.0, 1.0]) {
        ctx.drawRadialGradient(
            gradient,
            startCenter: CGPoint(x: size * 0.72, y: size * 0.76),
            startRadius: 0,
            endCenter: CGPoint(x: size * 0.5, y: size * 0.5),
            endRadius: size * 0.62,
            options: []
        )
    }

    // Geometric verso print frame (#1A0A12 fill, #FF2D78 border)
    let frameInset = size * 0.23
    let frameRect = CGRect(x: frameInset, y: frameInset, width: size - frameInset * 2, height: size - frameInset * 2)
    let frameRadius = size * 0.055
    let framePath = CGPath(roundedRect: frameRect, cornerWidth: frameRadius, cornerHeight: frameRadius, transform: nil)

    ctx.addPath(framePath)
    ctx.setFillColor(CGColor(srgbRed: 0.102, green: 0.039, blue: 0.071, alpha: 0.94))
    ctx.fillPath()

    ctx.addPath(framePath)
    ctx.setLineWidth(max(1.5, size * 0.028))
    ctx.setStrokeColor(CGColor(srgbRed: 1.0, green: 0.176, blue: 0.471, alpha: 1.0))
    ctx.strokePath()

    // Folded verso corner (#FF6EC7)
    let foldSize = frameRect.width * 0.27
    let foldPath = CGMutablePath()
    foldPath.move(to: CGPoint(x: frameRect.maxX - foldSize, y: frameRect.maxY))
    foldPath.addLine(to: CGPoint(x: frameRect.maxX, y: frameRect.maxY - foldSize))
    foldPath.addLine(to: CGPoint(x: frameRect.maxX - foldSize, y: frameRect.maxY - foldSize))
    foldPath.closeSubpath()
    ctx.addPath(foldPath)
    ctx.setFillColor(CGColor(srgbRed: 1.0, green: 0.431, blue: 0.780, alpha: 0.95))
    ctx.fillPath()

    // Catalog index bars (#F5E6ED and #FF2D78)
    let barX = frameRect.minX + frameRect.width * 0.15
    let barHeight = max(1.5, size * 0.038)

    let topBar = CGRect(
        x: barX,
        y: frameRect.minY + frameRect.height * 0.36,
        width: frameRect.width * 0.44,
        height: barHeight
    )
    ctx.addPath(CGPath(roundedRect: topBar, cornerWidth: barHeight / 2, cornerHeight: barHeight / 2, transform: nil))
    ctx.setFillColor(CGColor(srgbRed: 0.961, green: 0.902, blue: 0.929, alpha: 0.95))
    ctx.fillPath()

    let bottomBar = CGRect(
        x: barX,
        y: frameRect.minY + frameRect.height * 0.20,
        width: frameRect.width * 0.66,
        height: barHeight
    )
    ctx.addPath(CGPath(roundedRect: bottomBar, cornerWidth: barHeight / 2, cornerHeight: barHeight / 2, transform: nil))
    ctx.setFillColor(CGColor(srgbRed: 1.0, green: 0.176, blue: 0.471, alpha: 1.0))
    ctx.fillPath()

    ctx.addPath(outerPath)
    ctx.setLineWidth(max(1.0, size * 0.016))
    ctx.setStrokeColor(CGColor(srgbRed: 1.0, green: 0.176, blue: 0.471, alpha: 0.42))
    ctx.strokePath()

    ctx.restoreGState()
    NSGraphicsContext.restoreGraphicsState()

    return bitmap.representation(using: .png, properties: [:])
}

let specs: [(String, Int)] = [
    ("icon_16x16.png", 16),
    ("icon_16x16@2x.png", 32),
    ("icon_32x32.png", 32),
    ("icon_32x32@2x.png", 64),
    ("icon_128x128.png", 128),
    ("icon_128x128@2x.png", 256),
    ("icon_256x256.png", 256),
    ("icon_256x256@2x.png", 512),
    ("icon_512x512.png", 512),
    ("icon_512x512@2x.png", 1024)
]

for (filename, pixels) in specs {
    guard let pngData = drawIcon(pixelSize: pixels) else {
        fputs("Failed to render \(filename)\n", stderr)
        exit(1)
    }
    try pngData.write(to: outputDir.appendingPathComponent(filename))
}
