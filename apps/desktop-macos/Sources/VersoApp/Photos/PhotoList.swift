import AppKit
import VersoMetadata

/// The photos as a list. A click on a heading sorts them.
@MainActor
final class PhotoList: NSObject, NSTableViewDataSource, NSTableViewDelegate {
    let scrollView = NSScrollView()
    let table = PhotoTableView()

    private let browser: PhotoBrowser
    private let text: () -> AppText
    private var paths: [String] = []
    private var isShowingState = false

    init(browser: PhotoBrowser, text: @escaping () -> AppText) {
        self.browser = browser
        self.text = text
        super.init()
        let widths: [PhotoSort: Double] = [.name: 230, .date: 150, .place: 190, .people: 150, .rating: 70, .size: 80]
        for sort in PhotoSort.allCases {
            let column = NSTableColumn(identifier: .init(sort.rawValue))
            column.width = widths[sort] ?? 150
            column.minWidth = 50
            // The best photos, the largest and the latest come first.
            let startsAscending = ![.rating, .size, .modified].contains(sort)
            column.sortDescriptorPrototype = NSSortDescriptor(key: sort.rawValue, ascending: startsAscending)
            table.addTableColumn(column)
        }
        table.style = .inset
        table.usesAlternatingRowBackgroundColors = true
        table.allowsMultipleSelection = true
        table.allowsColumnReordering = true
        table.autosaveName = "VersoPhotoList"
        table.autosaveTableColumns = true
        table.setDraggingSourceOperationMask(.copy, forLocal: false)
        table.setDraggingSourceOperationMask([.copy, .move], forLocal: true)
        table.dataSource = self
        table.delegate = self
        table.target = self
        table.doubleAction = #selector(open)
        scrollView.documentView = table
        scrollView.hasVerticalScroller = true
        scrollView.hasHorizontalScroller = true
        scrollView.autohidesScrollers = true
        scrollView.drawsBackground = false
        showOptions()
    }

    func showPhotos() {
        paths = browser.shownPaths
        isShowingState = true
        table.rowHeight = (28 * TextSize.shared.factor).rounded()
        table.reloadData()
        isShowingState = false
        showSelection(reveals: false)
    }

    func showDetails() {
        let rows = table.rows(in: table.visibleRect)
        guard let range = Range(rows), !range.isEmpty else { return }
        table.reloadData(
            forRowIndexes: IndexSet(integersIn: range),
            columnIndexes: IndexSet(integersIn: 0..<table.numberOfColumns)
        )
    }

    func showOptions() {
        let text = text()
        for column in table.tableColumns {
            guard let sort = PhotoSort(rawValue: column.identifier.rawValue) else { continue }
            column.title = sort.title(text)
        }
        table.headerView?.needsDisplay = true
        table.setAccessibilityLabel(text.photos)
        let order = NSSortDescriptor(key: browser.sort.rawValue, ascending: !browser.isDescending)
        guard table.sortDescriptors.first != order else { return }
        isShowingState = true
        table.sortDescriptors = [order]
        isShowingState = false
    }

    func showSelection(reveals: Bool) {
        let rows = IndexSet(paths.indices.filter { browser.selection.contains(paths[$0]) })
        if rows != table.selectedRowIndexes {
            isShowingState = true
            table.selectRowIndexes(rows, byExtendingSelection: false)
            isShowingState = false
        }
        if reveals, let first = rows.first { table.scrollRowToVisible(first) }
    }

    func path(at event: NSEvent) -> String? {
        let row = table.row(at: table.convert(event.locationInWindow, from: nil))
        return paths.indices.contains(row) ? paths[row] : nil
    }

    func screenFrame(of path: String) -> NSRect? {
        guard let row = paths.firstIndex(of: path), let window = table.window,
              let cell = table.view(atColumn: 0, row: row, makeIfNecessary: false) as? NSTableCellView,
              let picture = cell.imageView, !cell.visibleRect.isEmpty else { return nil }
        return window.convertToScreen(picture.convert(picture.bounds, to: nil))
    }

    @objc private func open() {
        if table.clickedRow >= 0 { table.gestures?.openLarge() }
    }

    // MARK: - NSTableViewDataSource

    func numberOfRows(in tableView: NSTableView) -> Int { paths.count }

    func tableView(_ tableView: NSTableView, pasteboardWriterForRow row: Int) -> (any NSPasteboardWriting)? {
        URL(fileURLWithPath: paths[row]) as NSURL
    }

    func tableView(_ tableView: NSTableView, sortDescriptorsDidChange old: [NSSortDescriptor]) {
        // macOS also gives back the order that it saved, while the grid is on the screen.
        guard !isShowingState, browser.layout == .list, let order = tableView.sortDescriptors.first,
              let sort = order.key.flatMap(PhotoSort.init) else { return }
        browser.sort(by: sort, isDescending: !order.ascending)
    }

    // MARK: - NSTableViewDelegate

    func tableViewSelectionDidChange(_ notification: Notification) {
        guard !isShowingState else { return }
        browser.select(Set(table.selectedRowIndexes.map { paths[$0] }))
    }

    func tableView(_ tableView: NSTableView, viewFor column: NSTableColumn?, row: Int) -> NSView? {
        guard let column, let sort = PhotoSort(rawValue: column.identifier.rawValue),
              let photo = browser.photo(paths[row]) else { return nil }
        let known = tableView.makeView(withIdentifier: column.identifier, owner: nil) as? PhotoListCell
        let cell = known ?? PhotoListCell(column.identifier, hasPicture: sort == .name)
        let details = PhotoDescription(photo: photo, text: text())
        cell.show(
            details.value(of: sort),
            isMissing: sort == .date && details.date == nil,
            picture: sort == .name ? photo : nil,
            scale: tableView.window?.backingScaleFactor ?? 2
        )
        return cell
    }
}

private final class PhotoListCell: NSTableCellView {
    private let loader = ThumbnailLoader()

    init(_ identifier: NSUserInterfaceItemIdentifier, hasPicture: Bool) {
        super.init(frame: .zero)
        self.identifier = identifier
        let label = NSTextField(labelWithString: "")
        label.lineBreakMode = hasPicture ? .byTruncatingMiddle : .byTruncatingTail
        label.allowsExpansionToolTips = true
        label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        textField = label
        let row = NSStackView(views: [label])
        row.spacing = 7
        if hasPicture {
            let picture = NSImageView()
            picture.imageScaling = .scaleProportionallyUpOrDown
            picture.widthAnchor.constraint(equalToConstant: 30).isActive = true
            picture.heightAnchor.constraint(equalToConstant: 24).isActive = true
            imageView = picture
            // VoiceOver already reads the name beside it.
            picture.setAccessibilityElement(false)
            row.insertArrangedSubview(picture, at: 0)
        }
        row.translatesAutoresizingMaskIntoConstraints = false
        addSubview(row)
        NSLayoutConstraint.activate([
            row.leadingAnchor.constraint(equalTo: leadingAnchor),
            row.trailingAnchor.constraint(lessThanOrEqualTo: trailingAnchor),
            row.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Made in code") }

    func show(_ value: String, isMissing: Bool, picture: MediaMetadataSummary?, scale: CGFloat) {
        textField?.font = TextSize.shared.font(.body)
        textField?.stringValue = value
        textField?.textColor = isMissing ? .secondaryLabelColor : .labelColor
        if let picture {
            loader.show(picture, side: Int(30 * scale)) { [weak self] in self?.imageView?.image = $0 }
        }
    }
}

extension PhotoDescription {
    fileprivate func value(of sort: PhotoSort) -> String {
        switch sort {
        case .name: photo.filename
        case .date: date ?? text.noDate
        case .place: place ?? ""
        case .people: people
        case .rating: isFavorite ? "♥" : stars > 0 ? String(repeating: "★", count: stars) : ""
        case .size: photo.fileSizeBytes.formatted(.byteCount(style: .file).locale(text.locale))
        case .modified:
            Date(timeIntervalSince1970: Double(photo.modifiedAtUnixMs) / 1_000)
                .formatted(Date.FormatStyle(date: .abbreviated, time: .shortened, locale: text.locale))
        }
    }
}

extension PhotoSort {
    func title(_ text: AppText) -> String {
        switch self {
        case .name: text.sortName
        case .date: text.sortDate
        case .place: text.sortPlace
        case .people: text.sortPeople
        case .rating: text.sortRating
        case .size: text.sortSize
        case .modified: text.sortModified
        }
    }
}
