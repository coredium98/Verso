import AppKit

/// The part of the window between the sidebar and the inspector: the native photos, or the web
/// interface, which still draws the other screens. See `docs/adr/0004-native-mac-interface.md`.
@MainActor
final class MainContentController: NSViewController {
    let photos: PhotosViewController
    private let page: NSView

    init(photos: PhotosViewController, page: NSView) {
        self.photos = photos
        self.page = page
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Made in code") }

    override func loadView() {
        let root = NSView()
        addChild(photos)
        for part in [photos.view, page] {
            part.translatesAutoresizingMaskIntoConstraints = false
            root.addSubview(part)
        }
        let area = root.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            page.topAnchor.constraint(equalTo: area.topAnchor),
            page.bottomAnchor.constraint(equalTo: area.bottomAnchor),
            page.leadingAnchor.constraint(equalTo: area.leadingAnchor),
            page.trailingAnchor.constraint(equalTo: area.trailingAnchor),
            // The photos also scroll under the toolbar.
            photos.view.topAnchor.constraint(equalTo: root.topAnchor),
            photos.view.bottomAnchor.constraint(equalTo: root.bottomAnchor),
            photos.view.leadingAnchor.constraint(equalTo: area.leadingAnchor),
            photos.view.trailingAnchor.constraint(equalTo: area.trailingAnchor),
        ])
        view = root
        show(photos: false)
    }

    func show(photos showsPhotos: Bool) {
        photos.view.isHidden = !showsPhotos
        page.isHidden = showsPhotos
    }
}
