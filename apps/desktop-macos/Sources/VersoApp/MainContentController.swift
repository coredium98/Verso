import AppKit

/// The part of the window beside the sidebar: the native photos, the web interface, or both.
///
/// The screens that are not native yet are still drawn by the web interface. Beside the photos, it only
/// shows the details of the chosen ones. See `docs/adr/0004-native-mac-interface.md`.
@MainActor
final class MainContentController: NSViewController {
    /// The width that macOS gives to an inspector, with room for the fields.
    static let inspectorWidth = 300.0

    let photos: PhotosViewController
    private let page: NSView
    private let separator = NSBox()
    private var alone: [NSLayoutConstraint] = []
    private var besidePhotos: [NSLayoutConstraint] = []
    private var withoutPage: [NSLayoutConstraint] = []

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
        separator.boxType = .separator
        for part in [photos.view, page, separator] {
            part.translatesAutoresizingMaskIntoConstraints = false
            root.addSubview(part)
        }
        let area = root.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            page.topAnchor.constraint(equalTo: area.topAnchor),
            page.bottomAnchor.constraint(equalTo: area.bottomAnchor),
            page.trailingAnchor.constraint(equalTo: area.trailingAnchor),
            photos.view.topAnchor.constraint(equalTo: root.topAnchor),
            photos.view.bottomAnchor.constraint(equalTo: root.bottomAnchor),
            photos.view.leadingAnchor.constraint(equalTo: area.leadingAnchor),
            separator.topAnchor.constraint(equalTo: area.topAnchor),
            separator.bottomAnchor.constraint(equalTo: root.bottomAnchor),
            separator.trailingAnchor.constraint(equalTo: page.leadingAnchor),
            separator.widthAnchor.constraint(equalToConstant: 1),
        ])
        alone = [
            page.leadingAnchor.constraint(equalTo: area.leadingAnchor),
            photos.view.trailingAnchor.constraint(equalTo: area.trailingAnchor),
        ]
        besidePhotos = [
            page.widthAnchor.constraint(equalToConstant: Self.inspectorWidth),
            photos.view.trailingAnchor.constraint(equalTo: separator.leadingAnchor),
        ]
        withoutPage = [
            page.widthAnchor.constraint(equalToConstant: Self.inspectorWidth),
            photos.view.trailingAnchor.constraint(equalTo: area.trailingAnchor),
        ]
        view = root
        show(photos: false, page: true)
    }

    func show(photos showsPhotos: Bool, page showsPage: Bool) {
        NSLayoutConstraint.deactivate(alone + besidePhotos + withoutPage)
        NSLayoutConstraint.activate(!showsPhotos ? alone : showsPage ? besidePhotos : withoutPage)
        photos.view.isHidden = !showsPhotos
        page.isHidden = !showsPage
        separator.isHidden = !(showsPhotos && showsPage)
    }
}
