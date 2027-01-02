// Draws the icon of Verso: the back of a print with its handwriting and its year, and a corner that
// shows the photo.
//
//   swift scripts/generate-icon.swift --mac <folder>   AppIcon.iconset for iconutil, and Logos
//   swift scripts/generate-icon.swift --windows <folder>   the icons of the Windows app, and accent
//
// Logos and accent hold the logo in the other colours that a person can choose. Verso shows them
// while it is open.
import AppKit
import SwiftUI

func color(_ hex: UInt32, _ alpha: CGFloat = 1) -> CGColor {
    let part = { (shift: UInt32) in CGFloat((hex >> shift) & 0xFF) / 255 }
    return CGColor(srgbRed: part(16), green: part(8), blue: part(0), alpha: alpha)
}

func fill(_ context: CGContext, _ path: CGPath, _ colors: [CGColor], from start: CGPoint, to end: CGPoint) {
    let space = CGColorSpace(name: CGColorSpace.sRGB)
    context.saveGState()
    context.addPath(path)
    context.clip()
    context.drawLinearGradient(
        CGGradient(colorsSpace: space, colors: colors as CFArray, locations: nil)!,
        start: start, end: end, options: [.drawsBeforeStartLocation, .drawsAfterEndLocation]
    )
    context.restoreGState()
}

/// What is around the print, from top to bottom. The logo of Verso is rose.
typealias Background = (top: UInt32, bottom: UInt32)
let rose: Background = (0xFF8A7A, 0xF0386B)
/// Their names are those of `AccentColor` in the core. Pink is the rose of Verso.
let otherColors: [(name: String, background: Background)] = [
    ("blue", (0x62B4FF, 0x0A62E0)), ("purple", (0xC98BE2, 0x8636A6)), ("red", (0xFF8070, 0xD3222C)),
    ("orange", (0xFFBA62, 0xEC6A08)), ("yellow", (0xFFE070, 0xEFA400)), ("green", (0x92DC7C, 0x33913A)),
    ("graphite", (0xB8B8BE, 0x626268)),
]

/// `margin` is the part of the side that stays empty around the icon. Everything is drawn in a square
/// of 1024 points.
func drawIcon(pixels: Int, margin: CGFloat, background: Background = rose) -> Data {
    let bitmap = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels, bitsPerSample: 8, samplesPerPixel: 4,
        hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
    )!
    let context = NSGraphicsContext(bitmapImageRep: bitmap)!.cgContext
    context.interpolationQuality = .high
    context.scaleBy(x: CGFloat(pixels) / 1024, y: CGFloat(pixels) / 1024)
    // A shadow is measured in pixels, whatever the scale.
    let pixel = CGFloat(pixels) / 1024
    /// Thin lines disappear in the small sizes.
    let isSmall = pixels <= 32

    let side = 1024 * (1 - 2 * margin)
    let tile = CGRect(x: 1024 * margin, y: 1024 * margin, width: side, height: side)
    let shape = RoundedRectangle(cornerRadius: side * 0.225, style: .continuous).path(in: tile).cgPath
    if margin > 0.05 {
        context.saveGState()
        context.setShadow(offset: CGSize(width: 0, height: -10 * pixel), blur: 22 * pixel, color: color(0x000000, 0.28))
        context.addPath(shape)
        context.setFillColor(color(background.bottom))
        context.fillPath()
        context.restoreGState()
    }
    fill(context, shape, [color(background.top), color(background.bottom)], from: CGPoint(x: 512, y: tile.maxY), to: CGPoint(x: 512, y: tile.minY))

    context.addPath(shape)
    context.clip()
    context.translateBy(x: 512, y: 512)
    context.scaleBy(x: side / 824, y: side / 824)
    context.rotate(by: isSmall ? 0 : 0.1)

    // The print, without the corner that is turned.
    let print = isSmall ? CGRect(x: -280, y: -250, width: 560, height: 500) : CGRect(x: -272, y: -226, width: 544, height: 452)
    let turned: CGFloat = isSmall ? 280 : 250
    let round: CGFloat = 26
    let low = CGPoint(x: print.maxX - turned, y: print.minY), high = CGPoint(x: print.maxX, y: print.minY + turned)
    let paper = CGMutablePath()
    paper.move(to: low)
    paper.addArc(tangent1End: CGPoint(x: print.minX, y: print.minY), tangent2End: CGPoint(x: print.minX, y: print.maxY), radius: round)
    paper.addArc(tangent1End: CGPoint(x: print.minX, y: print.maxY), tangent2End: CGPoint(x: print.maxX, y: print.maxY), radius: round)
    paper.addArc(tangent1End: CGPoint(x: print.maxX, y: print.maxY), tangent2End: high, radius: round)
    paper.addLine(to: high)
    paper.closeSubpath()
    context.saveGState()
    context.setShadow(offset: CGSize(width: 0, height: -14 * pixel), blur: 40 * pixel, color: color(0x7A0F33, 0.45))
    context.addPath(paper)
    context.setFillColor(color(0xFFF8EC))
    context.fillPath()
    context.restoreGState()
    fill(context, paper, [color(0xFFFDF7), color(0xF6EAD6)], from: CGPoint(x: 0, y: print.maxY), to: CGPoint(x: 0, y: print.minY))

    // What someone wrote on the back.
    context.setStrokeColor(color(0x3A4A7A))
    context.setLineCap(.round)
    context.setLineJoin(.round)
    context.setLineWidth(isSmall ? 62 : 24)
    if isSmall {
        context.move(to: CGPoint(x: -185, y: 120))
        context.addLine(to: CGPoint(x: 185, y: 120))
        context.move(to: CGPoint(x: -185, y: -20))
        context.addLine(to: CGPoint(x: -20, y: -20))
    } else {
        // The peaks of a quick signature.
        var pen = CGPoint(x: -196, y: 92)
        context.move(to: pen)
        for (rise, step) in [(78.0, 58.0), (40, 50), (40, 50), (84, 58), (40, 50), (40, 50), (30, 66)] {
            let next = CGPoint(x: pen.x + step, y: 92)
            context.addCurve(
                to: next, control1: CGPoint(x: pen.x + step * 0.95, y: 92 + rise),
                control2: CGPoint(x: pen.x + step * 0.1, y: 92 + rise * 1.15)
            )
            pen = next
        }
        context.strokePath()
        context.setLineWidth(17)
        // The year, as on so many prints: 1985.
        func digit(_ x: CGFloat, _ points: [(CGFloat, CGFloat)]) {
            let all = points.map { CGPoint(x: x + $0.0 * 38, y: -66 + $0.1 * 84) }
            context.move(to: all[0])
            for k in 1..<all.count - 1 {
                let middle = CGPoint(x: (all[k].x + all[k + 1].x) / 2, y: (all[k].y + all[k + 1].y) / 2)
                context.addQuadCurve(to: k == all.count - 2 ? all[k + 1] : middle, control: all[k])
            }
        }
        digit(-194, [(0.1, 0.72), (0.3, 0.8), (0.5, 1), (0.48, 0.5), (0.42, 0)])
        digit(-155, [(0.95, 0.8), (0.75, 1.08), (0.1, 1.05), (0.02, 0.55), (0.5, 0.35), (0.98, 0.65), (0.95, 0.9), (0.85, 0.4), (0.6, 0)])
        digit(-102, [(0.9, 0.85), (0.6, 1.12), (0.05, 0.98), (0.15, 0.6), (0.85, 0.42), (0.95, 0.02), (0.4, -0.12), (0.02, 0.15), (0.2, 0.5), (0.85, 0.65), (0.9, 0.85)])
        digit(-48, [(0.95, 1), (0.6, 1), (0.25, 0.98), (0.2, 0.75), (0.15, 0.52), (0.6, 0.72), (1.02, 0.35), (0.7, -0.08), (0.02, 0.08)])
    }
    context.strokePath()

    // The corner, turned over: a sky, a sun and a hill.
    let tip = CGPoint(x: low.x, y: high.y)
    let corner = CGMutablePath()
    corner.move(to: low)
    corner.addArc(tangent1End: tip, tangent2End: high, radius: round)
    corner.addLine(to: high)
    corner.closeSubpath()
    context.saveGState()
    context.setShadow(offset: CGSize(width: -8 * pixel, height: 8 * pixel), blur: 26 * pixel, color: color(0x3A2A20, 0.4))
    context.addPath(corner)
    context.setFillColor(color(0xFFFFFF))
    context.fillPath()
    context.restoreGState()
    let edge: CGFloat = isSmall ? 44 : 30
    let picture = CGMutablePath()
    picture.move(to: CGPoint(x: tip.x + edge, y: tip.y - edge))
    picture.addLine(to: CGPoint(x: high.x, y: tip.y - edge))
    picture.addLine(to: CGPoint(x: high.x, y: high.y))
    picture.addLine(to: CGPoint(x: low.x, y: low.y))
    picture.addLine(to: CGPoint(x: tip.x + edge, y: low.y))
    picture.closeSubpath()
    context.saveGState()
    context.addPath(corner)
    context.clip()
    fill(context, picture, [color(0x2F8DE8), color(0x8EDBFF)], from: tip, to: CGPoint(x: (low.x + high.x) / 2, y: (low.y + high.y) / 2))
    context.addPath(picture)
    context.clip()
    if !isSmall {
        context.setFillColor(color(0xFFD84D))
        context.fillEllipse(in: CGRect(x: tip.x + 50, y: tip.y - 104, width: 50, height: 50))
    }
    context.setFillColor(color(0x35B46B))
    context.fillEllipse(in: CGRect(x: low.x - 10, y: low.y - 120, width: 330, height: 220))
    context.restoreGState()

    return bitmap.representation(using: .png, properties: [:])!
}

/// Windows reads PNG pictures in an icon file: a list of sizes, then the pictures.
func windowsIcon(_ pictures: [(pixels: Int, png: Data)]) -> Data {
    var file = Data()
    func append(_ value: Int, bytes: Int) { for byte in 0..<bytes { file.append(UInt8(value >> (8 * byte) & 0xFF)) } }
    append(0, bytes: 2); append(1, bytes: 2); append(pictures.count, bytes: 2)
    var place = 6 + 16 * pictures.count
    for (pixels, png) in pictures {
        append(pixels % 256, bytes: 1); append(pixels % 256, bytes: 1); append(0, bytes: 2)
        append(1, bytes: 2); append(32, bytes: 2); append(png.count, bytes: 4); append(place, bytes: 4)
        place += png.count
    }
    pictures.forEach { file.append($0.png) }
    return file
}

let arguments = CommandLine.arguments.dropFirst()
guard arguments.count == 2, let system = arguments.first, ["--mac", "--windows"].contains(system) else {
    fputs("Usage: generate-icon.swift --mac <folder> | --windows <folder>\n", stderr)
    exit(1)
}
let output = URL(fileURLWithPath: arguments.last!, isDirectory: true)
func makeFolder(_ name: String) throws -> URL {
    let folder = output.appendingPathComponent(name, isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    return folder
}

if system == "--mac" {
    // The margin that Apple gives to the icons of the Mac: 824 points of 1024.
    let margin = 100.0 / 1024
    let iconset = try makeFolder("AppIcon.iconset")
    for points in [16, 32, 128, 256, 512] {
        let draw = { (pixels: Int) in drawIcon(pixels: pixels, margin: margin) }
        try draw(points).write(to: iconset.appendingPathComponent("icon_\(points)x\(points).png"))
        try draw(points * 2).write(to: iconset.appendingPathComponent("icon_\(points)x\(points)@2x.png"))
    }
    let logos = try makeFolder("Logos")
    for (name, background) in otherColors {
        try drawIcon(pixels: 512, margin: margin, background: background)
            .write(to: logos.appendingPathComponent("\(name).png"))
    }
} else {
    // The icons of Windows use all their place.
    let margin = 0.02
    let draw = { (pixels: Int) in drawIcon(pixels: pixels, margin: margin) }
    for (name, pixels) in [("32x32", 32), ("128x128", 128), ("128x128@2x", 256), ("icon", 512)] {
        try draw(pixels).write(to: output.appendingPathComponent("\(name).png"))
    }
    let sizes = [16, 24, 32, 48, 64, 128, 256]
    try windowsIcon(sizes.map { ($0, draw($0)) }).write(to: output.appendingPathComponent("icon.ico"))
    // The small one for the title bar and near the clock, the next for the taskbar and Alt+Tab, and
    // the large one for the news.
    let accent = try makeFolder("accent")
    for (name, background) in otherColors {
        for pixels in [32, 64, 144] {
            try drawIcon(pixels: pixels, margin: margin, background: background)
                .write(to: accent.appendingPathComponent("\(name)-\(pixels).png"))
        }
    }
}
