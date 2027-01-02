import AppKit

/// Holds a view that is in the window only while it can be seen. A hidden collection whose headers stay at
/// the top computes its layout again at each frame, for nobody: a fifth of a core, as long as it is hidden.
final class SeenView: NSView {
    private let content: NSView

    init(_ content: NSView) {
        self.content = content
        super.init(frame: .zero)
        fill(with: content)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Made in code") }

    override func viewDidHide() {
        super.viewDidHide()
        content.removeFromSuperview()
    }

    override func viewDidUnhide() {
        super.viewDidUnhide()
        if content.superview == nil { fill(with: content) }
    }
}

extension NSView {
    /// Adds a view that takes the whole room.
    func fill(with view: NSView) {
        view.translatesAutoresizingMaskIntoConstraints = false
        addSubview(view)
        NSLayoutConstraint.activate([
            view.topAnchor.constraint(equalTo: topAnchor),
            view.bottomAnchor.constraint(equalTo: bottomAnchor),
            view.leadingAnchor.constraint(equalTo: leadingAnchor),
            view.trailingAnchor.constraint(equalTo: trailingAnchor),
        ])
    }
}
