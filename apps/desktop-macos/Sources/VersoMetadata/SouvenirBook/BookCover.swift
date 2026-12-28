import CoreGraphics
import Foundation

/// The first page: up to three photos, the title, and what the book is about.
struct BookCover {
    private static let maxPeople = 8
    private static let photoBox = CGRect(x: 56, y: 318, width: 500, height: 404)
    private static let titleTop: CGFloat = 250

    let photos: [BookPhoto]
    let title: String
    let subtitle: String?
    let isEnglish: Bool

    func draw(on canvas: BookCanvas) {
        drawPhotos(on: canvas)
        canvas.draw(
            summary,
            in: CGRect(x: 64, y: 262, width: 484, height: 22),
            style: BookTextStyle(
                font: "HelveticaNeue-Medium", size: 8.5, color: \.inkSecondary, kern: 2, lineSpacing: 2
            )
        )
        var top = drawTitle(on: canvas)
        if let subtitle, !subtitle.isEmpty {
            canvas.draw(
                subtitle,
                in: CGRect(x: 72, y: top - 26, width: 468, height: 26),
                style: BookTextStyle(
                    font: "HelveticaNeue-Light", size: 13, color: \.inkSecondary, kern: 0.3, lineSpacing: 3
                )
            )
            top -= 36
        }
        drawPeople(on: canvas, below: top)
        canvas.draw(
            isEnglish ? "VERSO  ·  PRIVATE ARCHIVE" : "VERSO  ·  ARCHIVE PRIVÉE",
            in: CGRect(x: 64, y: 36, width: 484, height: 18),
            style: BookTextStyle(font: "HelveticaNeue-Medium", size: 7.5, color: \.inkTertiary, kern: 2.2)
        )
    }

    private func drawPhotos(on canvas: BookCanvas) {
        if photos.count == 1 {
            canvas.draw(photos[0], in: Self.photoBox, framing: .whole, maxPixelSize: 1800)
            return
        }
        for (photo, box) in zip(photos, photos.count == 2 ? Self.twoBoxes : Self.threeBoxes) {
            canvas.draw(photo, in: box, framing: .fill, maxPixelSize: 1600)
        }
    }

    private static var twoBoxes: [CGRect] {
        let gutter: CGFloat = 14
        let width = (photoBox.width - gutter) / 2
        return [photoBox.minX, photoBox.minX + width + gutter].map {
            CGRect(x: $0, y: photoBox.minY + 14, width: width, height: photoBox.height - 28)
        }
    }

    /// A tall photo on the left, and two small ones on the right.
    private static var threeBoxes: [CGRect] {
        let gutter: CGFloat = 12
        let leftWidth: CGFloat = 316
        let right = photoBox.minX + leftWidth + gutter
        let width = photoBox.width - leftWidth - gutter
        let height = (photoBox.height - gutter) / 2
        return [
            CGRect(x: photoBox.minX, y: photoBox.minY, width: leftWidth, height: photoBox.height),
            CGRect(x: right, y: photoBox.minY + height + gutter, width: width, height: height),
            CGRect(x: right, y: photoBox.minY, width: width, height: height),
        ]
    }

    private var summary: String {
        let word = isEnglish ? "PHOTOGRAPH" : "PHOTOGRAPHIE"
        let count = "\(photos.count) \(word)\(photos.count == 1 ? "" : "S")"
        return [BookPhoto.yearRange(of: photos), count].compactMap { $0 }.joined(separator: "   ·   ")
    }

    /// Draws the title and the line under it. Returns where the next text starts.
    private func drawTitle(on canvas: BookCanvas) -> CGFloat {
        let size: CGFloat = title.count > 34 ? 23 : (title.count > 22 ? 27 : 31)
        let style = BookTextStyle(
            font: "Georgia-Bold", size: size, color: \.inkPrimary, kern: -0.3, lineSpacing: 4
        )
        let needed = ceil(canvas.height(of: title, width: 484, style: style)) + 6
        let height = min(84, max(34, needed))
        let bottom = Self.titleTop - height
        canvas.draw(title, in: CGRect(x: 64, y: bottom, width: 484, height: height), style: style)
        canvas.fill(CGRect(x: 288, y: bottom - 14, width: 36, height: 1.5), with: \.accent)
        return bottom - 30
    }

    private func drawPeople(on canvas: BookCanvas, below top: CGFloat) {
        let people = BookPhoto.uniqueNames(photos.flatMap(\.people))
        guard !people.isEmpty else { return }
        let names = people.prefix(Self.maxPeople).joined(separator: ", ")
        let more = people.count > Self.maxPeople ? "…" : ""
        canvas.draw(
            "\(isEnglish ? "Featuring" : "Avec") \(names)\(more)",
            in: CGRect(x: 84, y: max(64, top - 38), width: 444, height: 38),
            style: BookTextStyle(
                font: "Georgia-Italic", size: 10.5, color: \.inkTertiary, kern: 0.1, lineSpacing: 3
            )
        )
    }
}
