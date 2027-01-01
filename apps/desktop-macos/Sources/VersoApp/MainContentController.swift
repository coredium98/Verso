import AppKit

/// The part of the window between the sidebar and the inspector: the photos, the overview of a folder, or
/// the web interface, which still draws the other screens. See `docs/adr/0004-native-mac-interface.md`.
@MainActor
final class MainContentController: NSViewController {
    let photos: PhotosViewController
    let overview: NSViewController
    private let page: NSView

    init(photos: PhotosViewController, overview: NSViewController, page: NSView) {
        self.photos = photos
        self.overview = overview
        self.page = page
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Made in code") }

    override func loadView() {
        let root = NSView()
        [photos, overview].forEach(addChild)
        for part in [photos.view, overview.view, page] {
            part.translatesAutoresizingMaskIntoConstraints = false
            root.addSubview(part)
        }
        let area = root.safeAreaLayoutGuide
        // The photos and the overview also scroll under the toolbar.
        for native in [photos.view, overview.view] {
            NSLayoutConstraint.activate([
                native.topAnchor.constraint(equalTo: root.topAnchor),
                native.bottomAnchor.constraint(equalTo: root.bottomAnchor),
                native.leadingAnchor.constraint(equalTo: area.leadingAnchor),
                native.trailingAnchor.constraint(equalTo: area.trailingAnchor),
            ])
        }
        NSLayoutConstraint.activate([
            page.topAnchor.constraint(equalTo: area.topAnchor),
            page.bottomAnchor.constraint(equalTo: area.bottomAnchor),
            page.leadingAnchor.constraint(equalTo: area.leadingAnchor),
            page.trailingAnchor.constraint(equalTo: area.trailingAnchor),
        ])
        view = root
        show(.page)
    }

    func show(_ screen: WindowModel.Screen) {
        photos.view.isHidden = screen != .photos
        overview.view.isHidden = screen != .overview
        page.isHidden = screen != .page
    }
}
