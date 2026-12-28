import CoreGraphics
import CoreText
import Foundation

/// How a text of the book looks.
struct BookTextStyle {
    let font: String
    let size: CGFloat
    let color: KeyPath<BookTheme, CGColor>
    var alignment: CTTextAlignment = .center
    var kern: CGFloat = 0
    var lineSpacing: CGFloat = 1

    /// The attributes that CoreText needs, for a color of the theme.
    func attributedString(_ text: String, theme: BookTheme) -> CFAttributedString? {
        let attributes: [CFString: Any] = [
            kCTFontAttributeName: CTFontCreateWithName(font as CFString, size, nil),
            kCTForegroundColorAttributeName: theme[keyPath: color],
            kCTParagraphStyleAttributeName: paragraphStyle,
            kCTKernAttributeName: NSNumber(value: Double(kern)),
        ]
        return CFAttributedStringCreate(nil, text as CFString, attributes as CFDictionary)
    }

    private var paragraphStyle: CTParagraphStyle {
        withUnsafePointer(to: alignment) { alignment in
            withUnsafePointer(to: lineSpacing) { lineSpacing in
                let settings = [
                    CTParagraphStyleSetting(
                        spec: .alignment,
                        valueSize: MemoryLayout<CTTextAlignment>.size,
                        value: alignment
                    ),
                    CTParagraphStyleSetting(
                        spec: .lineSpacingAdjustment,
                        valueSize: MemoryLayout<CGFloat>.size,
                        value: lineSpacing
                    ),
                ]
                return CTParagraphStyleCreate(settings, settings.count)
            }
        }
    }
}

/// Draws texts, lines and framed photos on the pages of the book.
struct BookCanvas {
    enum Framing {
        /// The whole photo, inside the box.
        case whole
        /// The box is full. The faces stay visible.
        case fill
    }

    /// Without faces, the middle of the photo moves up a little, so that heads are not cut.
    private static let defaultFocus = CGPoint(x: 0.5, y: 0.38)
    private static let maxTextHeight: CGFloat = 600

    let context: CGContext
    let theme: BookTheme

    func fill(_ rect: CGRect, with color: KeyPath<BookTheme, CGColor>) {
        context.saveGState()
        context.setFillColor(theme[keyPath: color])
        context.fill(rect)
        context.restoreGState()
    }

    // MARK: - Texts

    func height(of text: String, width: CGFloat, style: BookTextStyle) -> CGFloat {
        guard let string = style.attributedString(text, theme: theme) else { return style.size * 1.3 }
        return CTFramesetterSuggestFrameSizeWithConstraints(
            CTFramesetterCreateWithAttributedString(string),
            CFRange(location: 0, length: 0),
            nil,
            CGSize(width: width, height: Self.maxTextHeight),
            nil
        ).height
    }

    func draw(_ text: String, in rect: CGRect, style: BookTextStyle) {
        guard let string = style.attributedString(text, theme: theme) else { return }
        let frame = CTFramesetterCreateFrame(
            CTFramesetterCreateWithAttributedString(string),
            CFRange(location: 0, length: 0),
            CGPath(rect: rect, transform: nil),
            nil
        )
        context.saveGState()
        context.textMatrix = .identity
        CTFrameDraw(frame, context)
        context.restoreGState()
    }

    // MARK: - Photos

    /// Draws the photo on its mat. A photo that cannot be read leaves the box empty.
    func draw(_ photo: BookPhoto, in box: CGRect, framing: Framing, maxPixelSize: Int) {
        guard let image = FaceDetector.decodeUprightCGImage(inFilePath: photo.path, maxPixelSize: maxPixelSize)
        else { return }
        let size = CGSize(width: max(1, image.width), height: max(1, image.height))
        let inside = box.insetBy(dx: theme.matPadding, dy: theme.matPadding)
        let target = switch framing {
        case .whole: Self.fit(size, in: inside)
        case .fill: Self.cover(inside, with: size, focus: Self.focus(on: photo.faces))
        }
        let visible = framing == .whole ? target : inside

        drawMat(visible.insetBy(dx: -theme.matPadding, dy: -theme.matPadding))
        context.saveGState()
        if framing == .fill {
            context.clip(to: visible)
        }
        context.interpolationQuality = .high
        context.draw(image, in: target)
        context.restoreGState()
    }

    private static func fit(_ size: CGSize, in box: CGRect) -> CGRect {
        let scale = min(box.width / size.width, box.height / size.height)
        let width = size.width * scale
        let height = size.height * scale
        return CGRect(
            x: box.minX + (box.width - width) / 2,
            y: box.minY + (box.height - height) / 2,
            width: width,
            height: height
        )
    }

    private static func cover(_ box: CGRect, with size: CGSize, focus: CGPoint) -> CGRect {
        let scale = max(box.width / size.width, box.height / size.height)
        let width = size.width * scale
        let height = size.height * scale
        // Faces are measured from the top of the photo, and pages from the bottom.
        let x = box.midX - focus.x * width
        let y = box.midY - (1 - focus.y) * height
        return CGRect(
            x: min(box.minX, max(box.maxX - width, x)),
            y: min(box.minY, max(box.maxY - height, y)),
            width: width,
            height: height
        )
    }

    private static func focus(on faces: [FaceRegion]) -> CGPoint {
        guard !faces.isEmpty else { return defaultFocus }
        let count = Double(faces.count)
        return CGPoint(
            x: faces.map(\.x).reduce(0, +) / count,
            y: faces.map(\.y).reduce(0, +) / count
        )
    }

    private func drawMat(_ rect: CGRect) {
        context.saveGState()
        context.setShadow(
            offset: CGSize(width: 0, height: -4),
            blur: theme.shadowBlur,
            color: CGColor(red: 0, green: 0, blue: 0, alpha: theme.shadowAlpha)
        )
        context.setFillColor(theme.matFill)
        context.fill(rect)
        context.restoreGState()

        context.saveGState()
        context.setStrokeColor(theme.matStroke)
        context.setLineWidth(0.5)
        context.stroke(rect)
        context.restoreGState()
    }
}
