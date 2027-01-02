import AppKit
import VersoMetadata

/// A photo of the grid. The selection looks like the one of the icons of the Finder.
final class PhotoTile: NSCollectionViewItem {
    static let identifier = NSUserInterfaceItemIdentifier("photo")

    private let loader = ThumbnailLoader()
    private let tile = PhotoTileView()

    override func loadView() { view = tile }

    func show(_ photo: MediaMetadataSummary, text: AppText, isUnsaved: Bool, scale: CGFloat, size: Double) {
        tile.show(PhotoDescription(photo: photo, text: text), isUnsaved: isUnsaved)
        loader.show(photo, side: Int(size * scale)) { [weak tile] in tile?.picture = $0 }
    }

    override var isSelected: Bool { didSet { updateLook() } }
    override var highlightState: NSCollectionViewItem.HighlightState { didSet { updateLook() } }

    /// The selection turns grey when the keys go somewhere else.
    func updateLook() {
        let isChosen = switch highlightState {
        case .forSelection: true
        case .forDeselection: false
        default: isSelected
        }
        let isActive = view.window?.isKeyWindow == true && view.window?.firstResponder === collectionView
        tile.selection = !isChosen ? .none : isActive ? .active : .inactive
    }

    override func prepareForReuse() {
        super.prepareForReuse()
        loader.cancel()
        tile.picture = nil
    }
}

final class PhotoTileView: NSView {
    enum Selection {
        case none
        case active
        case inactive
    }

    /// The name and the date under the picture.
    static var textHeight: Double { 44 * TextSize.shared.factor }
    private static let margin = 6.0

    var picture: NSImage? {
        didSet {
            guard picture !== oldValue else { return }
            pictureView.layer?.contents = picture
            needsLayout = true
        }
    }

    var selection = Selection.none {
        didSet {
            guard selection != oldValue else { return }
            nameLabel.textColor = selection == .active ? .alternateSelectedControlTextColor : .labelColor
            setAccessibilitySelected(selection != .none)
            needsDisplay = true
        }
    }

    private let pictureView = NSView()
    private let nameLabel = NSTextField(labelWithString: "")
    private let detailLabel = NSTextField(labelWithString: "")
    private let starsMark = PhotoMark()
    private let videoMark = PhotoMark()
    private let cloudMark = PhotoMark()
    private let unsavedMark = PhotoMark()
    /// Width divided by height, known before the picture itself.
    private var ratio = 1.0

    override init(frame: NSRect) {
        super.init(frame: frame)
        pictureView.wantsLayer = true
        pictureView.layer?.contentsGravity = .resizeAspectFill
        pictureView.layer?.cornerRadius = 3
        pictureView.layer?.masksToBounds = true
        for label in [nameLabel, detailLabel] {
            label.alignment = .center
            label.lineBreakMode = .byTruncatingMiddle
            label.allowsExpansionToolTips = true
        }
        detailLabel.textColor = .secondaryLabelColor
        detailLabel.lineBreakMode = .byTruncatingTail
        [pictureView, nameLabel, detailLabel, starsMark, videoMark, cloudMark, unsavedMark].forEach(addSubview)
        setAccessibilityElement(true)
        setAccessibilityRole(.image)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Made in code") }

    override var isFlipped: Bool { true }
    override func accessibilityChildren() -> [Any]? { [] }

    func show(_ details: PhotoDescription, isUnsaved: Bool) {
        let photo = details.photo
        nameLabel.wear(TextSize.shared.font(.callout))
        detailLabel.wear(TextSize.shared.font(.subheadline))
        nameLabel.stringValue = photo.filename
        let lines = [details.date ?? details.text.noDate, details.shortPlace].compactMap { $0 }
        detailLabel.stringValue = lines.joined(separator: " · ")
        if let width = photo.pixelWidth, let height = photo.pixelHeight, width > 0, height > 0 {
            ratio = Double(width) / Double(height)
        } else {
            ratio = 4 / 3
        }
        starsMark.show(
            details.stars == 0 ? nil : details.isFavorite ? .heartFill : .starFill,
            details.isFavorite ? "" : String(details.stars)
        )
        videoMark.show(photo.mediaKind == .video ? .playFill : nil)
        cloudMark.show(photo.isCloudEvicted ? .icloudAndArrowDown : nil)
        unsavedMark.show(isUnsaved ? .pencil : nil)
        toolTip = isUnsaved ? details.text.notSaved : nil
        setAccessibilityLabel(details.spoken + (isUnsaved ? ", \(details.text.notSaved)" : ""))
        needsLayout = true
    }

    /// The square around the picture.
    private var plate: NSRect {
        NSRect(x: 0, y: 0, width: bounds.width, height: bounds.height - Self.textHeight)
    }

    /// The picture itself on the screen.
    var pictureFrame: NSRect { pictureView.frame }

    override func layout() {
        super.layout()
        let room = plate.insetBy(dx: Self.margin, dy: Self.margin)
        let ratio = picture.map { $0.size.width / max($0.size.height, 1) } ?? ratio
        let width = min(room.width, room.height * ratio)
        let size = NSSize(width: width.rounded(), height: (width / ratio).rounded())
        let frame = NSRect(
            x: (room.midX - size.width / 2).rounded(), y: (room.midY - size.height / 2).rounded(),
            width: size.width, height: size.height
        )
        pictureView.frame = frame

        let nameHeight = nameLabel.intrinsicContentSize.height
        // The size of the cell has the margins of the text, which the intrinsic size leaves out.
        let nameWidth = min((nameLabel.cell?.cellSize.width ?? 0).rounded(.up), bounds.width - 12)
        nameLabel.frame = NSRect(
            x: ((bounds.width - nameWidth) / 2).rounded(), y: plate.maxY + 4, width: nameWidth, height: nameHeight
        )
        detailLabel.frame = NSRect(
            x: 2, y: nameLabel.frame.maxY + 3, width: bounds.width - 4,
            height: detailLabel.intrinsicContentSize.height
        )
        let gap = 5.0
        place(starsMark) { NSPoint(x: frame.minX + gap, y: frame.maxY - $0.height - gap) }
        place(videoMark) { NSPoint(x: frame.maxX - $0.width - gap, y: frame.maxY - $0.height - gap) }
        place(cloudMark) { NSPoint(x: frame.maxX - $0.width - gap, y: frame.minY + gap) }
        place(unsavedMark) { _ in NSPoint(x: frame.minX + gap, y: frame.minY + gap) }
        needsDisplay = true
    }

    private func place(_ mark: PhotoMark, at origin: (NSSize) -> NSPoint) {
        // Nearly every photo has none: a mark that is not shown costs nothing.
        guard !mark.isHidden else { return }
        let size = mark.size
        mark.frame = NSRect(origin: origin(size), size: size)
    }

    override func draw(_ dirtyRect: NSRect) {
        if picture == nil {
            NSColor.quaternarySystemFill.setFill()
            NSBezierPath(roundedRect: pictureView.frame, xRadius: 3, yRadius: 3).fill()
        }
        guard selection != .none else { return }
        NSColor.unemphasizedSelectedContentBackgroundColor.setFill()
        NSBezierPath(roundedRect: plate, xRadius: 8, yRadius: 8).fill()
        guard selection == .active else { return }
        NSColor.selectedContentBackgroundColor.setFill()
        NSBezierPath(roundedRect: nameLabel.frame.insetBy(dx: -5, dy: -1.5), xRadius: 5, yRadius: 5).fill()
    }
}

/// A small mark over a picture, readable on every colour. Its place is calculated here: a stack view would
/// solve constraints for each photo that goes by.
private final class PhotoMark: NSView {
    private static let margins = NSSize(width: 5, height: 2)
    private static let gap = 2.0

    private let symbol = NSImageView()
    private let label = NSTextField(labelWithString: "")
    private(set) var size = NSSize.zero

    init() {
        super.init(frame: .zero)
        isHidden = true
        wantsLayer = true
        layer?.cornerRadius = 5
        layer?.backgroundColor = NSColor.black.withAlphaComponent(0.6).cgColor
        symbol.symbolConfiguration = .init(textStyle: .caption1, scale: .medium)
        symbol.contentTintColor = .white
        symbol.imageScaling = .scaleNone
        label.textColor = .white
        [symbol, label].forEach(addSubview)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Made in code") }

    func show(_ icon: Symbol?, _ text: String = "") {
        isHidden = icon == nil
        guard let icon else { return }
        symbol.image = icon.image()
        label.wear(TextSize.shared.font(.caption1))
        label.stringValue = text
        label.isHidden = text.isEmpty

        let (picture, words) = (symbol.intrinsicContentSize, text.isEmpty ? .zero : label.intrinsicContentSize)
        let inside = max(picture.height, words.height)
        size = NSSize(
            width: (Self.margins.width * 2 + picture.width + (text.isEmpty ? 0 : Self.gap + words.width)).rounded(.up),
            height: (Self.margins.height * 2 + inside).rounded(.up)
        )
        // A symbol draws a little outside of the size that it gives.
        symbol.frame = symbol.frame(forAlignmentRect: NSRect(
            x: Self.margins.width, y: (size.height - picture.height) / 2, width: picture.width, height: picture.height
        ))
        label.frame = NSRect(
            x: Self.margins.width + picture.width + Self.gap, y: (size.height - words.height) / 2, width: words.width, height: words.height
        )
    }
}

private extension NSTextField {
    /// The same font again would measure and draw the text again.
    func wear(_ font: NSFont) {
        if self.font != font { self.font = font }
    }
}
