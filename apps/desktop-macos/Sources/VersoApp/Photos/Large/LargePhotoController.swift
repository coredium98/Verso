import AppKit
import AVFoundation
import SwiftUI
import VersoMetadata

/// What the bar below a large photo shows and changes.
@MainActor
@Observable
final class LargePhotoState {
    fileprivate(set) var zoom = 1.0
    fileprivate(set) var largestZoom = 4.0
    fileprivate(set) var isPlaying = false
    fileprivate(set) var canPlay = false
    @ObservationIgnored fileprivate(set) var zoomTo: (Double) -> Void = { _ in }
    @ObservationIgnored fileprivate(set) var play: (Bool) -> Void = { _ in }
}

/// The chosen photo in large. The arrows go to the others, and the panel beside it describes it.
@MainActor
final class LargePhotoController: NSViewController {
    private static let slideTime = Duration.seconds(4)
    private static let pauseBeforeSharpening = Duration.milliseconds(150)
    /// Enough for most windows, and read in an instant.
    private static let firstSide = 2048
    /// Enough for a print of 70 cm. More would fill the memory with a large scan.
    private static let mostPixels = 8192
    private static let hidesFacesKey = "HidesFaceNames"

    let state = LargePhotoState()
    let stage = PhotoStage()
    /// The slideshow started or stopped.
    var playingChanged: () -> Void = {}

    private let browser: PhotoBrowser
    private let model: WindowModel
    private let settings: UserDefaults
    private var shown: MediaMetadataSummary?
    private var loading: Task<Void, Never>?
    private var sharpening: Task<Void, Never>?
    private var slide: Task<Void, Never>?
    private var wakefulness: (any NSObjectProtocol)?

    init(browser: PhotoBrowser, model: WindowModel, settings: UserDefaults = .standard) {
        self.browser = browser
        self.model = model
        self.settings = settings
        super.init(nibName: nil, bundle: nil)
        state.zoomTo = { [weak self] in self?.stage.zoom(to: $0) }
        state.play = { [weak self] in self?.play($0) }
        stage.step = { [weak self] in self?.browser.step($0) }
        stage.changed = { [weak self] in self?.zoomChanged() }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Made in code") }

    override func loadView() {
        let root = NSView()
        let legend = NSHostingView(rootView: PhotoLegend(browser: browser, model: model, state: state).readable())
        for part in [stage, legend] {
            part.translatesAutoresizingMaskIntoConstraints = false
            root.addSubview(part)
        }
        // It takes the width of the window, and only says how high it is.
        legend.sizingOptions = .intrinsicContentSize
        legend.setContentHuggingPriority(.required, for: .vertical)
        legend.setContentHuggingPriority(.init(1), for: .horizontal)
        legend.setContentCompressionResistancePriority(.init(1), for: .horizontal)
        NSLayoutConstraint.activate([
            stage.topAnchor.constraint(equalTo: root.topAnchor, constant: 12),
            stage.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 12),
            stage.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -12),
            stage.bottomAnchor.constraint(equalTo: legend.topAnchor, constant: -12),
            legend.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            legend.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            legend.bottomAnchor.constraint(equalTo: root.bottomAnchor),
        ])
        view = root
    }

    // MARK: - Photo

    /// Shows the photo that is open now, or frees everything.
    func update() {
        guard browser.isLarge else { return close() }
        // A photo that just left is replaced right after.
        guard let photo = browser.largePhoto else { return }
        let text = model.text
        let position = browser.shownPaths.firstIndex(of: photo.filePath) ?? 0
        stage.allowSteps(back: position > 0, forward: position < browser.shownPaths.count - 1)
        stage.describe(
            PhotoDescription(photo: photo, text: text).spoken, previous: text.previousPhoto, next: text.nextPhoto
        )
        state.canPlay = browser.hasManyPictures

        let previous = shown
        shown = photo
        showFaces()
        let isOther = previous?.filePath != photo.filePath
        guard isOther || previous?.modifiedAtUnixMs != photo.modifiedAtUnixMs else {
            // A photo is listed before its size is read.
            stage.allow(longestSide: longestSide)
            return sharpen()
        }
        if isOther {
            stage.zoom(to: 1)
            stage.show(nil as AVPlayer?)
            // The small picture of the grid, until the large one is ready.
            let scale = view.window?.backingScaleFactor ?? 2
            let small = PhotoThumbnails.shared.ready(photo, side: Int(browser.tileSize * scale))
            display(small)
            if previous != nil { announce(photo) }
            planSlide()
        }
        stage.show(note: photo.isCloudEvicted ? text.photoInCloud : nil)
        load(photo)
    }

    func close() {
        [loading, sharpening].forEach { $0?.cancel() }
        play(false)
        shown = nil
        stage.show(nil as AVPlayer?)
        stage.zoom(to: 1)
        stage.show(nil, longestSide: nil)
    }

    private func load(_ photo: MediaMetadataSummary) {
        loading?.cancel()
        sharpening?.cancel()
        loading = Task {
            if photo.mediaKind == .video, !photo.isCloudEvicted, !state.isPlaying {
                let movie = AVURLAsset(url: URL(fileURLWithPath: photo.filePath))
                let canPlay = (try? await movie.load(.isPlayable)) == true
                guard !Task.isCancelled else { return }
                if canPlay { return stage.show(AVPlayer(playerItem: AVPlayerItem(asset: movie))) }
                stage.show(note: model.text.cannotPlayVideo)
            }
            let picture = await PhotoThumbnails.shared.load(photo, side: Self.firstSide)
            guard !Task.isCancelled else { return }
            if let picture { display(picture) }
            sharpen()
            await prepareNeighbors(of: photo)
        }
    }

    /// The one of the file that is open, in pixels. 0 until it is read.
    private var longestSide: Int { max(shown?.pixelWidth ?? 0, shown?.pixelHeight ?? 0) }

    private func display(_ picture: NSImage?) {
        let image = picture?.cgImage(forProposedRect: nil, context: nil, hints: nil)
        stage.show(image, longestSide: longestSide)
    }

    /// So that the arrows show the next photo at once.
    private func prepareNeighbors(of photo: MediaMetadataSummary) async {
        guard let position = browser.shownPaths.firstIndex(of: photo.filePath) else { return }
        for index in [position + 1, position - 1] where browser.shownPaths.indices.contains(index) {
            guard !Task.isCancelled, let next = browser.photo(browser.shownPaths[index]) else { return }
            _ = await PhotoThumbnails.shared.load(next, side: Self.firstSide)
        }
    }

    /// Reads more pixels of the file when the picture is enlarged.
    private func sharpen() {
        guard let photo = shown, photo.isLocalPhoto, stage.hasPicture else { return }
        let most = min(longestSide, Self.mostPixels)
        guard stage.neededPixels > stage.shownPixels, Double(most) > stage.shownPixels else { return }
        sharpening?.cancel()
        sharpening = Task {
            try? await Task.sleep(for: Self.pauseBeforeSharpening)
            guard !Task.isCancelled else { return }
            let side = stage.neededPixels > 4096 ? most : min(most, 4096)
            let path = photo.filePath
            let picture = await Task.detached(priority: .userInitiated) {
                ThumbnailEncoder.picture(forFilePath: path, maxPixelSize: side)
            }.value
            guard !Task.isCancelled, let picture else { return }
            stage.show(picture, longestSide: longestSide)
        }
    }

    private func zoomChanged() {
        if state.zoom != stage.zoom { state.zoom = stage.zoom }
        if state.largestZoom != stage.largestZoom { state.largestZoom = stage.largestZoom }
        sharpen()
    }

    private func announce(_ photo: MediaMetadataSummary) {
        NSAccessibility.post(element: stage, notification: .announcementRequested, userInfo: [
            .announcement: PhotoDescription(photo: photo, text: model.text).spoken,
            .priority: NSAccessibilityPriorityLevel.high.rawValue,
        ])
    }

    // MARK: - Faces

    var showsFaceNames: Bool {
        get { !settings.bool(forKey: Self.hidesFacesKey) }
        set {
            settings.set(!newValue, forKey: Self.hidesFacesKey)
            showFaces()
        }
    }

    private func showFaces() {
        let isVisible = showsFaceNames && !state.isPlaying && shown?.mediaKind == .photo
        stage.show(faces: isVisible ? shown?.faceRegions ?? [] : [])
    }

    // MARK: - Slideshow

    func play(_ isPlaying: Bool) {
        guard isPlaying != state.isPlaying, !isPlaying || state.canPlay else { return }
        state.isPlaying = isPlaying
        if isPlaying {
            wakefulness = ProcessInfo.processInfo.beginActivity(
                options: [.userInitiated, .idleDisplaySleepDisabled], reason: "Slideshow"
            )
        } else if let wakefulness {
            ProcessInfo.processInfo.endActivity(wakefulness)
            self.wakefulness = nil
        }
        stage.zoom(to: 1)
        showFaces()
        planSlide()
        // A slideshow shows pictures only.
        if isPlaying, shown?.mediaKind == .video { browser.showNextPicture() }
        playingChanged()
    }

    /// The slideshow starts again after the last photo.
    private func planSlide() {
        slide?.cancel()
        guard state.isPlaying else { return }
        slide = Task {
            try? await Task.sleep(for: Self.slideTime)
            if !Task.isCancelled { browser.showNextPicture() }
        }
    }

    // MARK: - Keys

    /// True when the key did something.
    func handle(_ event: NSEvent) -> Bool {
        switch event.specialKey {
        case .leftArrow?, .upArrow?:
            browser.step(-1)
            return true
        case .rightArrow?, .downArrow?:
            browser.step(1)
            return true
        default: break
        }
        switch event.charactersIgnoringModifiers {
        case "\u{1b}": state.isPlaying ? play(false) : browser.enlarge(false)
        case " " where state.isPlaying: play(false)
        case " " where stage.player != nil:
            stage.player?.timeControlStatus == .paused ? stage.player?.play() : stage.player?.pause()
        case " ", "\r", "\u{3}": browser.enlarge(false)
        case "+", "=": stage.zoom(to: stage.zoom * 1.25)
        case "-": stage.zoom(to: stage.zoom / 1.25)
        // First shows the whole photo again. Otherwise this key removes the stars.
        case "0" where stage.zoom > 1.01: stage.zoom(to: 1)
        default: return false
        }
        return true
    }
}

/// What is known about the photo, when the panel beside it is hidden.
private struct PhotoLegend: View {
    let browser: PhotoBrowser
    let model: WindowModel
    let state: LargePhotoState

    var body: some View {
        if let photo = browser.largePhoto, state.isPlaying || !model.showsInspector {
            let details = PhotoDescription(photo: photo, text: model.text)
            let facts = [details.date, details.place, details.people].compactMap { $0 }.filter { !$0.isEmpty }
            let caption = photo.caption?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if !facts.isEmpty || !caption.isEmpty {
                VStack(spacing: 3) {
                    if !caption.isEmpty { Text(caption).lineLimit(4) }
                    if !facts.isEmpty {
                        Text(facts.joined(separator: " · ")).textStyle(.callout).foregroundStyle(.secondary).lineLimit(2)
                    }
                }
                .multilineTextAlignment(.center)
                .frame(maxWidth: 640)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 16)
                .padding(.bottom, 12)
                .frame(maxWidth: .infinity)
            }
        }
    }
}
