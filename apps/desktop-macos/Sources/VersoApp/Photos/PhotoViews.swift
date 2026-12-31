import AppKit

/// What the grid and the list ask for. They answer the mouse and the keys in the same way.
@MainActor
protocol PhotoGestures: AnyObject {
    func openLarge()
    /// True when the key did something.
    func handle(_ event: NSEvent) -> Bool
    /// A click outside the selection starts a new one, like in the Finder.
    func menu(for event: NSEvent) -> NSMenu?
    func zoom(by factor: Double)
    func copyPhotos()
    func selectAllPhotos()
    var hasSelection: Bool { get }
}

final class PhotoCollectionView: NSCollectionView, NSMenuItemValidation {
    weak var gestures: (any PhotoGestures)?
    var focusChanged: () -> Void = {}

    override func viewWillMove(toWindow next: NSWindow?) {
        super.viewWillMove(toWindow: next)
        for name in [NSWindow.didBecomeKeyNotification, NSWindow.didResignKeyNotification] {
            NotificationCenter.default.removeObserver(self, name: name, object: nil)
            guard let next else { continue }
            NotificationCenter.default.addObserver(self, selector: #selector(keysMoved), name: name, object: next)
        }
    }

    @objc private func keysMoved() { focusChanged() }

    override func becomeFirstResponder() -> Bool {
        defer { Task { focusChanged() } }
        return super.becomeFirstResponder()
    }

    override func resignFirstResponder() -> Bool {
        defer { Task { focusChanged() } }
        return super.resignFirstResponder()
    }

    override func keyDown(with event: NSEvent) {
        if gestures?.handle(event) != true { super.keyDown(with: event) }
    }

    override func mouseDown(with event: NSEvent) {
        super.mouseDown(with: event)
        let point = convert(event.locationInWindow, from: nil)
        if event.clickCount == 2, indexPathForItem(at: point) != nil { gestures?.openLarge() }
    }

    override func menu(for event: NSEvent) -> NSMenu? { gestures?.menu(for: event) }
    override func magnify(with event: NSEvent) { gestures?.zoom(by: 1 + event.magnification) }
    override func selectAll(_ sender: Any?) { gestures?.selectAllPhotos() }
    @objc func copy(_ sender: Any?) { gestures?.copyPhotos() }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        item.action == #selector(copy(_:)) ? gestures?.hasSelection == true : true
    }
}

final class PhotoTableView: NSTableView, NSMenuItemValidation {
    weak var gestures: (any PhotoGestures)?

    override func keyDown(with event: NSEvent) {
        if gestures?.handle(event) != true { super.keyDown(with: event) }
    }

    override func menu(for event: NSEvent) -> NSMenu? { gestures?.menu(for: event) }
    override func selectAll(_ sender: Any?) { gestures?.selectAllPhotos() }
    @objc func copy(_ sender: Any?) { gestures?.copyPhotos() }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        item.action == #selector(copy(_:)) ? gestures?.hasSelection == true : true
    }
}
