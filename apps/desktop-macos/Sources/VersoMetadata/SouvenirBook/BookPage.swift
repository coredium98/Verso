import CoreGraphics
import Foundation

/// A page with one to four photos and their captions.
struct BookPage {
    private static let left: CGFloat = 56
    private static let width: CGFloat = 500
    private static let gutter: CGFloat = 16
    private static let columnWidth = (width - gutter) / 2

    let photos: [BookPhoto]
    let bookTitle: String
    let number: Int
    let isEnglish: Bool

    func draw(on canvas: BookCanvas) {
        drawHeaderAndNumber(on: canvas)
        switch photos.count {
        case 1: drawOne(on: canvas)
        case 2: drawTwo(on: canvas)
        case 3: drawThree(on: canvas)
        default: drawFour(on: canvas)
        }
    }

    // MARK: - Photos

    private func drawOne(on canvas: BookCanvas) {
        canvas.draw(
            photos[0],
            in: CGRect(x: Self.left, y: 248, width: Self.width, height: 470),
            framing: .whole,
            maxPixelSize: 2200
        )
        canvas.fill(CGRect(x: 288, y: 224, width: 36, height: 0.75), with: \.hairline)
        drawCaption(
            of: photos[0], in: CGRect(x: 78, y: 64, width: 456, height: 150), isCompact: false, on: canvas
        )
    }

    private func drawTwo(on canvas: BookCanvas) {
        for (index, photo) in photos.enumerated() {
            let bottom: CGFloat = index == 0 ? 472 : 132
            canvas.draw(
                photo,
                in: CGRect(x: Self.left, y: bottom, width: Self.width, height: 246),
                framing: .whole,
                maxPixelSize: 1800
            )
            drawCaption(
                of: photo,
                in: CGRect(x: 78, y: bottom - 66, width: 456, height: 56),
                isCompact: true,
                on: canvas
            )
        }
        canvas.fill(CGRect(x: 246, y: 392, width: 120, height: 0.5), with: \.hairline)
    }

    /// A wide photo above two small ones.
    private func drawThree(on canvas: BookCanvas) {
        let wide = CGRect(x: Self.left, y: 410, width: Self.width, height: 308)
        canvas.draw(photos[0], in: wide, framing: .fill, maxPixelSize: 1800)
        drawShortCaption(of: photos[0], in: Self.captionBox(under: wide, gap: 8), on: canvas)
        for (column, photo) in photos.dropFirst().enumerated() {
            let box = Self.smallBox(column: column, bottom: 108, height: 244)
            canvas.draw(photo, in: box, framing: .fill, maxPixelSize: 1400)
            drawShortCaption(of: photo, in: Self.captionBox(under: box, gap: 8), on: canvas)
        }
    }

    private func drawFour(on canvas: BookCanvas) {
        for (index, photo) in photos.enumerated() {
            let box = Self.smallBox(column: index % 2, bottom: index < 2 ? 452 : 114, height: 266)
            canvas.draw(photo, in: box, framing: .fill, maxPixelSize: 1400)
            drawShortCaption(of: photo, in: Self.captionBox(under: box, gap: 6), on: canvas)
        }
    }

    private static func smallBox(column: Int, bottom: CGFloat, height: CGFloat) -> CGRect {
        let x = left + CGFloat(column) * (columnWidth + gutter)
        return CGRect(x: x, y: bottom, width: columnWidth, height: height)
    }

    private static func captionBox(under photo: CGRect, gap: CGFloat) -> CGRect {
        let height: CGFloat = 34
        return CGRect(x: photo.minX, y: photo.minY - gap - height, width: photo.width, height: height)
    }

    // MARK: - Texts

    private func drawHeaderAndNumber(on canvas: BookCanvas) {
        canvas.draw(
            bookTitle.uppercased(),
            in: CGRect(x: Self.left, y: 748, width: 260, height: 16),
            style: BookTextStyle(
                font: "HelveticaNeue-Medium", size: 7.5, color: \.inkTertiary, alignment: .left, kern: 1.5
            )
        )
        let context = [BookPhoto.yearRange(of: photos), photos.compactMap(\.city).min()].compactMap { $0 }
        if !context.isEmpty {
            canvas.draw(
                context.joined(separator: "  ·  ").uppercased(),
                in: CGRect(x: 316, y: 748, width: 240, height: 16),
                style: BookTextStyle(
                    font: "HelveticaNeue-Light", size: 7.5, color: \.inkTertiary, alignment: .right, kern: 1.2
                )
            )
        }
        canvas.fill(CGRect(x: Self.left, y: 740, width: Self.width, height: 0.5), with: \.hairline)

        // As in a bound book: even numbers on the left, odd ones on the right.
        let isLeftPage = number.isMultiple(of: 2)
        canvas.draw(
            String(format: "%02d", number),
            in: CGRect(x: isLeftPage ? Self.left : 508, y: 28, width: 48, height: 16),
            style: BookTextStyle(
                font: "HelveticaNeue-Light",
                size: 8.5,
                color: \.inkTertiary,
                alignment: isLeftPage ? .left : .right,
                kern: 1
            )
        )
    }

    private func drawCaption(of photo: BookPhoto, in box: CGRect, isCompact: Bool, on canvas: BookCanvas) {
        let headlineHeight: CGFloat = isCompact ? 18 : 22
        var bottom = box.maxY - headlineHeight
        canvas.draw(
            photo.date ?? photo.place ?? photo.name,
            in: CGRect(x: box.minX, y: bottom, width: box.width, height: headlineHeight),
            style: BookTextStyle(
                font: "Georgia-Bold", size: isCompact ? 11.5 : 13.5, color: \.inkPrimary, lineSpacing: 2
            )
        )

        let place = photo.date == nil ? nil : photo.place
        let people = photo.people.isEmpty
            ? nil
            : "\(isEnglish ? "With" : "Avec") \(photo.people.joined(separator: ", "))"
        let details = [place, people].compactMap { $0 }
        if !details.isEmpty {
            let height: CGFloat = isCompact ? 16 : 18
            bottom -= height + 2
            canvas.draw(
                details.joined(separator: "  ·  "),
                in: CGRect(x: box.minX, y: bottom, width: box.width, height: height),
                style: BookTextStyle(
                    font: "HelveticaNeue-Medium",
                    size: isCompact ? 8.5 : 9.5,
                    color: \.inkSecondary,
                    kern: 0.4,
                    lineSpacing: 2
                )
            )
        }

        if let caption = photo.caption {
            canvas.draw(
                caption,
                in: CGRect(x: box.minX, y: box.minY, width: box.width, height: max(18, bottom - box.minY - 4)),
                style: BookTextStyle(
                    font: "Georgia-Italic",
                    size: isCompact ? 9.5 : 11,
                    color: \.inkSecondary,
                    kern: 0.1,
                    lineSpacing: isCompact ? 2.5 : 4.5
                )
            )
        }
    }

    /// Two lines under a small photo.
    private func drawShortCaption(of photo: BookPhoto, in box: CGRect, on canvas: BookCanvas) {
        let details = [photo.date, photo.place].compactMap { $0 }
        canvas.draw(
            details.isEmpty ? photo.name : details.joined(separator: " · "),
            in: CGRect(x: box.minX, y: box.maxY - 15, width: box.width, height: 15),
            style: BookTextStyle(
                font: "HelveticaNeue-Medium", size: 8.5, color: \.inkPrimary, alignment: .left, kern: 0.1
            )
        )
        let story = photo.caption ?? photo.people.joined(separator: ", ")
        guard !story.isEmpty else { return }
        canvas.draw(
            story,
            in: CGRect(x: box.minX, y: box.minY, width: box.width, height: 17),
            style: BookTextStyle(
                font: "Georgia-Italic", size: 8.5, color: \.inkSecondary, alignment: .left, lineSpacing: 1.5
            )
        )
    }
}
