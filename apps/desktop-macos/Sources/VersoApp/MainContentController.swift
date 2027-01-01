import AppKit

/// The part of the window between the sidebar and the inspector: the photos, the overview of a folder, its
/// organization, or the button that adds the first folder. See `docs/adr/0004-native-mac-interface.md`.
@MainActor
final class MainContentController: NSViewController {
    let photos: PhotosViewController
    let overview: NSViewController
    let organize: NSViewController
    private let noFolder: NSViewController

    init(photos: PhotosViewController, overview: NSViewController, organize: NSViewController, noFolder: NSViewController) {
        self.photos = photos
        self.overview = overview
        self.organize = organize
        self.noFolder = noFolder
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Made in code") }

    override func loadView() {
        let root = NSView()
        let area = root.safeAreaLayoutGuide
        for screen in [photos, overview, organize, noFolder] {
            addChild(screen)
            let part = screen.view
            part.translatesAutoresizingMaskIntoConstraints = false
            root.addSubview(part)
            // The screens also scroll under the toolbar.
            NSLayoutConstraint.activate([
                part.topAnchor.constraint(equalTo: root.topAnchor),
                part.bottomAnchor.constraint(equalTo: root.bottomAnchor),
                part.leadingAnchor.constraint(equalTo: area.leadingAnchor),
                part.trailingAnchor.constraint(equalTo: area.trailingAnchor),
            ])
        }
        view = root
        show(.noFolder)
    }

    func show(_ screen: WindowModel.Screen) {
        photos.view.isHidden = screen != .photos
        overview.view.isHidden = screen != .overview
        organize.view.isHidden = screen != .organize
        noFolder.view.isHidden = screen != .noFolder
    }
}
