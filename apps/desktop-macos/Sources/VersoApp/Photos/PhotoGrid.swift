import AppKit
import VersoMetadata

/// The photos as pictures, folder by folder.
@MainActor
final class PhotoGrid: NSObject, NSCollectionViewDelegate {
    let scrollView = NSScrollView()
    let collection = PhotoCollectionView()

    private let browser: PhotoBrowser
    private let text: () -> AppText
    private var photos: NSCollectionViewDiffableDataSource<String, String>?
    private var isShowingSelection = false
    /// The width of a tile once the columns share the room.
    private var side = 150.0
    private var shownSource: PhotoBrowser.Source?

    init(browser: PhotoBrowser, text: @escaping () -> AppText) {
        self.browser = browser
        self.text = text
        super.init()
        collection.isSelectable = true
        collection.allowsMultipleSelection = true
        collection.backgroundColors = [.clear]
        collection.collectionViewLayout = makeLayout()
        collection.register(PhotoTile.self, forItemWithIdentifier: PhotoTile.identifier)
        collection.register(
            PhotoFolderHeader.self,
            forSupplementaryViewOfKind: NSCollectionView.elementKindSectionHeader,
            withIdentifier: PhotoFolderHeader.identifier
        )
        // To another app, the photo is copied. Inside Verso, an album or a folder can take it.
        collection.setDraggingSourceOperationMask(.copy, forLocal: false)
        collection.setDraggingSourceOperationMask([.copy, .move], forLocal: true)
        collection.delegate = self
        collection.setAccessibilityLabel(text().photos)
        collection.focusChanged = { [weak self] in self?.updateLook() }

        scrollView.documentView = collection
        scrollView.hasVerticalScroller = true
        scrollView.drawsBackground = false

        let photos = NSCollectionViewDiffableDataSource<String, String>(collectionView: collection) {
            [weak self] collection, indexPath, path in
            let item = collection.makeItem(withIdentifier: PhotoTile.identifier, for: indexPath)
            if let tile = item as? PhotoTile { self?.fill(tile, path) }
            return item
        }
        photos.supplementaryViewProvider = { [weak self] collection, kind, indexPath in
            let view = collection.makeSupplementaryView(
                ofKind: kind, withIdentifier: PhotoFolderHeader.identifier, for: indexPath
            )
            guard let header = view as? PhotoFolderHeader else { return nil }
            self?.fill(header, indexPath.section)
            return header
        }
        self.photos = photos
    }

    // MARK: - Layout

    /// As many columns as fit. The tiles then share the whole width.
    private func makeLayout() -> NSCollectionViewLayout {
        NSCollectionViewCompositionalLayout { [weak self] _, environment in
            let margin = 16.0
            let gap = 12.0
            let width = environment.container.effectiveContentSize.width - 2 * margin
            let wanted = self?.browser.tileSize ?? 150
            let columns = max(1, Int((width + gap) / (wanted + gap)))
            let side = max(40, (width - gap * Double(columns - 1)) / Double(columns))
            self?.side = side
            let size = NSCollectionLayoutSize(
                widthDimension: .absolute(side.rounded(.down)),
                heightDimension: .absolute(side.rounded(.down) + PhotoTileView.textHeight)
            )
            let row = NSCollectionLayoutGroup.horizontal(
                layoutSize: .init(widthDimension: .fractionalWidth(1), heightDimension: size.heightDimension),
                subitem: NSCollectionLayoutItem(layoutSize: size),
                count: columns
            )
            row.interItemSpacing = .fixed(gap)
            let section = NSCollectionLayoutSection(group: row)
            section.interGroupSpacing = gap
            section.contentInsets = .init(top: 10, leading: margin, bottom: 18, trailing: margin)
            if let self, browser.sections.count > 1 {
                let header = NSCollectionLayoutBoundarySupplementaryItem(
                    layoutSize: .init(widthDimension: .fractionalWidth(1), heightDimension: .absolute(34 * TextSize.shared.factor)),
                    elementKind: NSCollectionView.elementKindSectionHeader,
                    alignment: .top
                )
                header.pinToVisibleBounds = true
                // From one side of the window to the other, over the photos that go below it.
                section.supplementariesFollowContentInsets = false
                section.boundarySupplementaryItems = [header]
            }
            return section
        }
    }

    // MARK: - What the browser says

    func showPhotos() {
        guard let photos else { return }
        var next = NSDiffableDataSourceSnapshot<String, String>()
        for section in browser.sections {
            next.appendSections([section.folder])
            next.appendItems(section.filePaths, toSection: section.folder)
        }
        let isSameFolder = shownSource == browser.source
        shownSource = browser.source
        let isSmall = max(next.numberOfItems, photos.snapshot().numberOfItems) < 1_000
        let isMoving = isSameFolder && isSmall && collection.window?.isVisible == true
            && !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        // The headers depend on the number of folders.
        collection.collectionViewLayout?.invalidateLayout()
        isShowingSelection = true
        photos.apply(next, animatingDifferences: isMoving)
        isShowingSelection = false
        if !isSameFolder { scrollToTop() }
        showSelection(reveals: false)
        showDetails()
    }

    func showDetails() {
        for indexPath in collection.indexPathsForVisibleItems() {
            guard let tile = collection.item(at: indexPath) as? PhotoTile,
                  let path = photos?.itemIdentifier(for: indexPath) else { continue }
            fill(tile, path)
        }
        updateHeaders()
    }

    /// Their button chooses all the photos below, or none of them.
    private func updateHeaders() {
        let kind = NSCollectionView.elementKindSectionHeader
        for indexPath in collection.indexPathsForVisibleSupplementaryElements(ofKind: kind) {
            let view = collection.supplementaryView(forElementKind: kind, at: indexPath)
            if let header = view as? PhotoFolderHeader { fill(header, indexPath.section) }
        }
    }

    func showSelection(reveals: Bool) {
        guard let photos else { return }
        let chosen = Set(browser.selection.compactMap(photos.indexPath(for:)))
        if chosen != collection.selectionIndexPaths {
            isShowingSelection = true
            collection.selectionIndexPaths = chosen
            isShowingSelection = false
        }
        updateLook()
        if reveals, let first = chosen.min() {
            collection.scrollToItems(at: [first], scrollPosition: .nearestHorizontalEdge.union(.nearestVerticalEdge))
        }
    }

    func resize() {
        collection.collectionViewLayout?.invalidateLayout()
        collection.layoutSubtreeIfNeeded()
        showDetails()
    }

    private func scrollToTop() {
        let clip = scrollView.contentView
        clip.scroll(to: NSPoint(x: 0, y: -scrollView.contentInsets.top))
        scrollView.reflectScrolledClipView(clip)
    }

    private func updateLook() {
        updateHeaders()
        for case let tile as PhotoTile in collection.visibleItems() { tile.updateLook() }
    }

    private func fill(_ tile: PhotoTile, _ path: String) {
        guard let photo = browser.photo(path) else { return }
        tile.show(
            photo,
            text: text(),
            isUnsaved: browser.unsavedPaths.contains(path),
            scale: collection.window?.backingScaleFactor ?? 2,
            size: side
        )
    }

    private func fill(_ header: PhotoFolderHeader, _ index: Int) {
        guard browser.sections.indices.contains(index) else { return }
        let section = browser.sections[index]
        let paths = Set(section.filePaths)
        let isSelected = paths.isSubset(of: browser.selection)
        let text = text()
        header.show(
            title: section.folder.isEmpty ? text.topOfFolder : section.folder,
            count: text.photoCount(paths.count),
            action: isSelected ? text.deselect : text.selectSection
        ) { [browser] in
            browser.select(isSelected ? browser.selection.subtracting(paths) : browser.selection.union(paths))
        }
    }

    /// Where the picture is on the screen, for the zoom of Quick Look.
    func screenFrame(of path: String) -> NSRect? {
        guard let indexPath = photos?.indexPath(for: path),
              let tile = collection.item(at: indexPath)?.view as? PhotoTileView,
              let window = tile.window, !tile.visibleRect.isEmpty else { return nil }
        return window.convertToScreen(tile.convert(tile.pictureFrame, to: nil))
    }

    func path(at event: NSEvent) -> String? {
        let point = collection.convert(event.locationInWindow, from: nil)
        return collection.indexPathForItem(at: point).flatMap { photos?.itemIdentifier(for: $0) }
    }

    // MARK: - NSCollectionViewDelegate

    func collectionView(_ collectionView: NSCollectionView, didSelectItemsAt indexPaths: Set<IndexPath>) {
        readSelection()
    }

    func collectionView(_ collectionView: NSCollectionView, didDeselectItemsAt indexPaths: Set<IndexPath>) {
        readSelection()
    }

    private func readSelection() {
        guard !isShowingSelection, let photos else { return }
        browser.select(Set(collection.selectionIndexPaths.compactMap(photos.itemIdentifier(for:))))
        updateLook()
    }

    func collectionView(
        _ collectionView: NSCollectionView, pasteboardWriterForItemAt indexPath: IndexPath
    ) -> (any NSPasteboardWriting)? {
        photos?.itemIdentifier(for: indexPath).map { URL(fileURLWithPath: $0) as NSURL }
    }
}

/// The name of a folder above its photos.
final class PhotoFolderHeader: NSVisualEffectView, NSCollectionViewElement {
    static let identifier = NSUserInterfaceItemIdentifier("folder")

    private let title = NSTextField(labelWithString: "")
    private let count = NSTextField(labelWithString: "")
    private let button = NSButton(title: "", target: nil, action: nil)
    private var action: () -> Void = {}

    override init(frame: NSRect) {
        super.init(frame: frame)
        material = .windowBackground
        blendingMode = .withinWindow
        title.lineBreakMode = .byTruncatingHead
        title.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        count.textColor = .secondaryLabelColor
        // The accent colour of macOS alone is too pale for a small text on white.
        button.bezelStyle = .accessoryBarAction
        button.target = self
        button.action = #selector(press)
        let row = NSStackView()
        row.setViews([title, count], in: .leading)
        row.setViews([button], in: .trailing)
        row.edgeInsets = NSEdgeInsets(top: 0, left: 18, bottom: 0, right: 16)
        row.frame = bounds
        row.autoresizingMask = [.width, .height]
        addSubview(row)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Made in code") }

    func show(title: String, count: String, action: String, _ run: @escaping () -> Void) {
        self.title.font = TextSize.shared.font(.headline)
        self.count.font = TextSize.shared.font(.subheadline)
        self.title.stringValue = title
        self.count.stringValue = count
        button.controlSize = TextSize.shared.scale == .large ? .regular : .small
        button.font = TextSize.shared.font(.subheadline)
        button.title = action
        self.action = run
    }

    @objc private func press() { action() }
}
