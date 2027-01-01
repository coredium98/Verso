import AppKit
import AVKit
import VersoMetadata

/// One picture that fills its place, and that a person can enlarge and move. At a zoom of 1, the whole
/// picture is visible.
final class PhotoStage: NSView, NSMenuItemValidation {
    private static let leastRoom = 4.0
    private static let doubleClickZoom = 2.0

    weak var gestures: (any PhotoGestures)?
    var step: (Int) -> Void = { _ in }
    /// The zoom, or the size of the window.
    var changed: () -> Void = {}

    private let scroll = StageScrollView()
    private let canvas = NSView()
    private let marks = FaceMarks()
    private let note = NSTextField(wrappingLabelWithString: "")
    private let before = NSButton()
    private let after = NSButton()
    private var movie: AVPlayerView?
    private var picture: CGImage?
    /// The longest side of the file itself, in pixels.
    private var longestSide = 0.0
    private var observations: [any NSObjectProtocol] = []

    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        canvas.wantsLayer = true
        canvas.layer?.contentsGravity = .resize
        canvas.layer?.minificationFilter = .trilinear
        let clip = CenteringClipView()
        clip.drawsBackground = false
        scroll.contentView = clip
        scroll.documentView = canvas
        scroll.drawsBackground = false
        scroll.hasVerticalScroller = true
        scroll.hasHorizontalScroller = true
        scroll.autohidesScrollers = true
        scroll.scrollerStyle = .overlay
        scroll.allowsMagnification = true
        scroll.minMagnification = 1
        scroll.maxMagnification = Self.leastRoom
        scroll.automaticallyAdjustsContentInsets = false
        scroll.swiped = { [weak self] in self?.step($0) }
        scroll.tappedTwice = { [weak self] in self?.toggleZoom(at: $0) }

        note.alignment = .center
        note.textColor = .secondaryLabelColor
        note.isHidden = true
        for (button, symbol, offset) in [(before, Symbol.chevronLeft, -1), (after, .chevronRight, 1)] {
            button.image = symbol.image()
            button.bezelStyle = .circular
            button.controlSize = .large
            button.tag = offset
            button.target = self
            button.action = #selector(stepFromButton)
            button.alphaValue = 0
            button.refusesFirstResponder = true
        }
        for view in [scroll, marks, note, before, after] {
            view.translatesAutoresizingMaskIntoConstraints = false
            addSubview(view)
        }
        NSLayoutConstraint.activate([
            note.centerXAnchor.constraint(equalTo: centerXAnchor),
            note.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -10),
            note.widthAnchor.constraint(lessThanOrEqualTo: widthAnchor, constant: -32),
            before.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 14),
            after.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -14),
            before.centerYAnchor.constraint(equalTo: centerYAnchor),
            after.centerYAnchor.constraint(equalTo: centerYAnchor),
        ] + [scroll, marks].flatMap(fill))

        clip.postsBoundsChangedNotifications = true
        observations = [
            NotificationCenter.default.addObserver(
                forName: NSView.boundsDidChangeNotification, object: clip, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.moved() }
            },
        ]
        setAccessibilityElement(true)
        setAccessibilityRole(.image)
        setAccessibilityChildren([before, after])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Made in code") }

    private func fill(_ view: NSView) -> [NSLayoutConstraint] {
        [
            view.topAnchor.constraint(equalTo: topAnchor),
            view.bottomAnchor.constraint(equalTo: bottomAnchor),
            view.leadingAnchor.constraint(equalTo: leadingAnchor),
            view.trailingAnchor.constraint(equalTo: trailingAnchor),
        ]
    }

    // MARK: - What is shown

    /// The longest side of the picture on the screen, in pixels.
    var neededPixels: Double {
        max(canvas.frame.width, canvas.frame.height) * zoom * (window?.backingScaleFactor ?? 2)
    }
    var shownPixels: Double { picture.map { Double(max($0.width, $0.height)) } ?? 0 }
    var hasPicture: Bool { picture != nil }

    /// `longestSide` is the one of the file, which can be larger than this picture.
    func show(_ picture: CGImage?, longestSide: Int?) {
        self.picture = picture
        canvas.layer?.contents = picture
        allow(longestSide: longestSide ?? 0)
    }

    /// How far the picture can be enlarged.
    func allow(longestSide: Int) {
        let side = max(Double(longestSide), shownPixels)
        self.longestSide = side
        fit()
    }

    func show(_ player: AVPlayer?) {
        movie?.player?.pause()
        movie?.removeFromSuperview()
        movie = nil
        guard let player else { return }
        let view = AVPlayerView()
        view.player = player
        view.controlsStyle = .floating
        view.translatesAutoresizingMaskIntoConstraints = false
        addSubview(view, positioned: .below, relativeTo: before)
        NSLayoutConstraint.activate(fill(view))
        movie = view
    }

    var player: AVPlayer? { movie?.player }

    func show(note text: String?) {
        note.stringValue = text ?? ""
        note.isHidden = text == nil
    }

    func show(faces: [FaceRegion]) {
        marks.faces = faces
        moved()
    }

    func describe(_ label: String, previous: String, next: String) {
        setAccessibilityLabel(label)
        for (button, title) in [(before, previous), (after, next)] {
            button.toolTip = title
            button.setAccessibilityLabel(title)
        }
    }

    func allowSteps(back: Bool, forward: Bool) {
        before.isHidden = !back
        after.isHidden = !forward
    }

    /// The picture on the screen, for Quick Look.
    var screenFrame: NSRect? {
        window?.convertToScreen(canvas.convert(canvas.bounds, to: nil))
    }

    // MARK: - Zoom

    var zoom: Double { scroll.magnification }
    var largestZoom: Double { scroll.maxMagnification }

    func zoom(to zoom: Double, at point: NSPoint? = nil, isAnimated: Bool = false) {
        guard hasPicture, movie == nil else { return }
        let zoom = min(max(zoom, 1), largestZoom)
        let visible = scroll.contentView.bounds
        let center = point ?? NSPoint(x: visible.midX, y: visible.midY)
        let isCalm = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        (isAnimated && !isCalm ? scroll.animator() : scroll).setMagnification(zoom, centeredAt: center)
    }

    private func toggleZoom(at point: NSPoint) {
        zoom(to: zoom > 1.01 ? 1 : Self.doubleClickZoom, at: point, isAnimated: true)
    }

    override func layout() {
        super.layout()
        fit()
    }

    /// Gives the whole room to the picture, and never more than one point for each pixel.
    private func fit() {
        guard let picture, bounds.width > 0, bounds.height > 0 else { return }
        let (width, height) = (Double(picture.width), Double(picture.height))
        let scale = min(bounds.width / width, bounds.height / height, longestSide / max(width, height))
        let size = NSSize(width: max(1, (width * scale).rounded()), height: max(1, (height * scale).rounded()))
        if canvas.frame.size != size { canvas.setFrameSize(size) }
        // Up to two points for each pixel.
        scroll.maxMagnification = max(Self.leastRoom, longestSide / max(size.width, size.height) * 2)
        scroll.contentView.scroll(to: scroll.contentView.constrainBoundsRect(scroll.contentView.bounds).origin)
        moved()
    }

    private func moved() {
        marks.picture = marks.convert(canvas.bounds, from: canvas)
        marks.needsDisplay = true
        changed()
    }

    // MARK: - Mouse and keys

    override var acceptsFirstResponder: Bool { true }

    override func keyDown(with event: NSEvent) {
        if gestures?.handle(event) != true { super.keyDown(with: event) }
    }

    override func mouseDown(with event: NSEvent) {
        window?.makeFirstResponder(self)
        if event.clickCount == 2 { toggleZoom(at: scroll.contentView.convert(event.locationInWindow, from: nil)) }
    }

    override func mouseDragged(with event: NSEvent) {
        guard zoom > 1 else { return }
        NSCursor.closedHand.set()
        let clip = scroll.contentView
        var visible = clip.bounds
        visible.origin.x -= event.deltaX / zoom
        visible.origin.y += event.deltaY / zoom
        clip.scroll(to: clip.constrainBoundsRect(visible).origin)
        scroll.reflectScrolledClipView(clip)
    }

    override func mouseUp(with event: NSEvent) { NSCursor.arrow.set() }

    override func menu(for event: NSEvent) -> NSMenu? { gestures?.menu(for: event) }
    @objc func copy(_ sender: Any?) { gestures?.copyPhotos() }
    func validateMenuItem(_ item: NSMenuItem) -> Bool { true }

    @objc private func stepFromButton(_ sender: NSButton) { step(sender.tag) }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(
            rect: .zero, options: [.mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect], owner: self
        ))
    }

    override func mouseEntered(with event: NSEvent) { showArrows(true) }
    override func mouseExited(with event: NSEvent) { showArrows(false) }

    private func showArrows(_ areVisible: Bool) {
        for button in [before, after] { button.animator().alphaValue = areVisible ? 1 : 0 }
    }
}

/// Keeps a picture in the middle when it is smaller than its place.
private final class CenteringClipView: NSClipView {
    override func constrainBoundsRect(_ proposed: NSRect) -> NSRect {
        var visible = super.constrainBoundsRect(proposed)
        guard let size = documentView?.frame.size else { return visible }
        if visible.width > size.width { visible.origin.x = (size.width - visible.width) / 2 }
        if visible.height > size.height { visible.origin.y = (size.height - visible.height) / 2 }
        return visible
    }
}

private final class StageScrollView: NSScrollView {
    private static let swipeLength = 60.0

    var swiped: (Int) -> Void = { _ in }
    var tappedTwice: (NSPoint) -> Void = { _ in }
    /// How far two fingers went. `nil` once this gesture did something.
    private var swipe: NSPoint? = .zero

    /// Two fingers move an enlarged picture. Otherwise they go to the next one.
    override func scrollWheel(with event: NSEvent) {
        guard magnification <= 1.01 else { return super.scrollWheel(with: event) }
        guard event.hasPreciseScrollingDeltas, event.momentumPhase.isEmpty else { return }
        if event.phase.contains(.began) { swipe = .zero }
        guard var length = swipe else { return }
        length.x += event.scrollingDeltaX
        length.y += event.scrollingDeltaY
        swipe = length
        guard abs(length.x) > Self.swipeLength, abs(length.x) > abs(length.y) * 2 else { return }
        swipe = nil
        swiped(length.x < 0 ? 1 : -1)
    }

    override func smartMagnify(with event: NSEvent) {
        tappedTwice(contentView.convert(event.locationInWindow, from: nil))
    }
}

/// The faces of the photo and their names. The lines and the letters keep their size when it is enlarged.
private final class FaceMarks: NSView {
    var faces: [FaceRegion] = []
    /// Where the picture is in this view.
    var picture = NSRect.zero

    /// The mouse goes to the picture.
    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func draw(_ dirtyRect: NSRect) {
        for face in faces {
            let frame = NSRect(
                x: picture.minX + (face.x - face.width / 2) * picture.width,
                // The position of a face starts at the top.
                y: picture.minY + (1 - face.y - face.height / 2) * picture.height,
                width: face.width * picture.width,
                height: face.height * picture.height
            )
            let box = NSBezierPath(roundedRect: frame, xRadius: 6, yRadius: 6)
            // White on a dark line: visible on every photo.
            box.lineWidth = 4
            NSColor.black.withAlphaComponent(0.45).setStroke()
            box.stroke()
            box.lineWidth = 2
            NSColor.white.setStroke()
            box.stroke()
            draw(face.name.trimmingCharacters(in: .whitespaces), under: frame)
        }
    }

    private func draw(_ name: String, under frame: NSRect) {
        guard !name.isEmpty else { return }
        let label = NSAttributedString(string: name, attributes: [
            .font: NSFont.preferredFont(forTextStyle: .callout), .foregroundColor: NSColor.white,
        ])
        let size = label.size()
        let plate = NSRect(
            x: frame.midX - size.width / 2 - 7, y: frame.minY - size.height - 10,
            width: size.width + 14, height: size.height + 4
        )
        NSColor.black.withAlphaComponent(0.7).setFill()
        NSBezierPath(roundedRect: plate, xRadius: plate.height / 2, yRadius: plate.height / 2).fill()
        label.draw(at: NSPoint(x: plate.minX + 7, y: plate.minY + 2))
    }
}
