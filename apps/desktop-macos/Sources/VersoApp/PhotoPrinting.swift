import AppKit
import VersoMetadata

/// Prints photos with the dialog of macOS, as large as the paper allows.
@MainActor
enum PhotoPrinting {
    static func operation(
        for photos: [MediaMetadataSummary], text: AppText, info: NSPrintInfo = .shared
    ) -> NSPrintOperation {
        let info = info.copy() as? NSPrintInfo ?? NSPrintInfo()
        let wide = photos.filter { photo in
            // Right after a folder opens, the list does not know the size of its photos yet.
            let sized = photo.pixelWidth == nil ? MediaMetadataInspector.inspect(filePath: photo.filePath) : photo
            return (sized?.pixelWidth ?? 0) > (sized?.pixelHeight ?? 0)
        }
        info.orientation = wide.count * 2 > photos.count ? .landscape : .portrait
        (info.topMargin, info.bottomMargin, info.leftMargin, info.rightMargin) = (18, 18, 18, 18)

        let options = PrintOptions(text: text)
        let pages = PrintedPages(paths: photos.map(\.filePath), options: options)
        let operation = NSPrintOperation(view: pages, printInfo: info)
        operation.jobTitle = photos.count == 1 ? photos[0].filename : "Verso"
        operation.printPanel.options.formUnion([.showsPaperSize, .showsOrientation, .showsPreview])
        operation.printPanel.addAccessoryController(options)
        return operation
    }
}

/// The choice that Verso adds to the dialog: how many photos go on each page.
final class PrintOptions: NSViewController, NSPrintPanelAccessorizing {
    static let choices = [1, 2, 4]

    /// The dialog draws its preview again when it changes.
    @objc dynamic var photosPerPage = 1
    private let text: AppText

    init(text: AppText) {
        self.text = text
        super.init(nibName: nil, bundle: nil)
        title = text.printLayout
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override func loadView() {
        let menu = NSPopUpButton()
        menu.addItems(withTitles: Self.choices.map(String.init))
        menu.selectItem(at: Self.choices.firstIndex(of: photosPerPage) ?? 0)
        menu.target = self
        menu.action = #selector(choose)
        menu.setAccessibilityLabel(text.photosPerPage)
        let row = NSStackView(views: [NSTextField(labelWithString: text.photosPerPage), menu])
        row.edgeInsets = NSEdgeInsets(top: 12, left: 20, bottom: 12, right: 20)
        row.setFrameSize(row.fittingSize)
        view = row
    }

    @objc private func choose(_ sender: NSPopUpButton) {
        photosPerPage = Self.choices[sender.indexOfSelectedItem]
    }

    func keyPathsForValuesAffectingPreview() -> Set<String> { ["photosPerPage"] }

    func localizedSummaryItems() -> [[NSPrintPanel.AccessorySummaryKey: String]] {
        [[.itemName: text.photosPerPage, .itemDescription: String(photosPerPage)]]
    }
}

/// The pages, one under the other. Each photo is read when its page is drawn.
final class PrintedPages: NSView {
    private static let gap: CGFloat = 12

    private let paths: [String]
    private let options: PrintOptions

    init(paths: [String], options: PrintOptions) {
        self.paths = paths
        self.options = options
        super.init(frame: .zero)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override var isFlipped: Bool { true }

    private var pageCount: Int { (paths.count + options.photosPerPage - 1) / options.photosPerPage }

    /// The paper, the direction and the number of photos can change while the dialog is open.
    override func knowsPageRange(_ range: NSRangePointer) -> Bool {
        guard let info = NSPrintOperation.current?.printInfo else { return false }
        let width = info.paperSize.width - info.leftMargin - info.rightMargin
        let height = info.paperSize.height - info.topMargin - info.bottomMargin
        setFrameSize(NSSize(width: width, height: height * CGFloat(pageCount)))
        range.pointee = NSRange(location: 1, length: pageCount)
        return true
    }

    override func rectForPage(_ page: Int) -> NSRect {
        let height = bounds.height / CGFloat(max(pageCount, 1))
        return NSRect(x: 0, y: height * CGFloat(page - 1), width: bounds.width, height: height)
    }

    override func draw(_ dirtyRect: NSRect) {
        for page in 1...max(pageCount, 1) where rectForPage(page).insetBy(dx: 1, dy: 1).intersects(dirtyRect) {
            let first = (page - 1) * options.photosPerPage
            let onPage = paths[first..<min(first + options.photosPerPage, paths.count)]
            for (path, cell) in zip(onPage, Self.cells(options.photosPerPage, in: rectForPage(page))) {
                draw(path, in: cell)
            }
        }
    }

    /// Two photos share the long side of the page.
    static func cells(_ count: Int, in page: NSRect) -> [NSRect] {
        let columns = count == 4 || (count == 2 && page.width > page.height) ? 2 : 1
        let rows = count / columns
        let width = (page.width - gap * CGFloat(columns - 1)) / CGFloat(columns)
        let height = (page.height - gap * CGFloat(rows - 1)) / CGFloat(rows)
        return (0..<count).map { index in
            NSRect(
                x: page.minX + CGFloat(index % columns) * (width + gap),
                y: page.minY + CGFloat(index / columns) * (height + gap),
                width: width, height: height
            )
        }
    }

    private func draw(_ path: String, in cell: NSRect) {
        // The preview does not need every pixel of the scan.
        let isPreview = NSPrintOperation.current?.preferredRenderingQuality == .responsive
        // 300 pixels for each inch of paper.
        let most = isPreview ? 1200 : Int(max(cell.width, cell.height) / 72 * 300)
        guard let context = NSGraphicsContext.current?.cgContext,
              let picture = FaceDetector.decodeUprightCGImage(inFilePath: path, maxPixelSize: most)
        else { return }
        let size = NSSize(width: picture.width, height: picture.height)
        // Like on photo paper, a photo turns when it is then larger.
        let isTurned = (size.width > size.height) != (cell.width > cell.height) && size.width != size.height
        let room = isTurned ? NSSize(width: cell.height, height: cell.width) : cell.size
        let scale = min(room.width / size.width, room.height / size.height)
        let drawn = NSSize(width: size.width * scale, height: size.height * scale)
        context.saveGState()
        context.translateBy(x: cell.midX, y: cell.midY)
        context.rotate(by: isTurned ? .pi / 2 : 0)
        // The page goes down, and pictures go up.
        context.scaleBy(x: 1, y: -1)
        context.interpolationQuality = .high
        context.draw(
            picture, in: NSRect(x: -drawn.width / 2, y: -drawn.height / 2, width: drawn.width, height: drawn.height)
        )
        context.restoreGState()
    }
}

extension AppText {
    fileprivate var printLayout: String { text("Layout of the Photos", "Disposition des photos") }
    fileprivate var photosPerPage: String { text("Photos per page:", "Photos par page :") }
}
