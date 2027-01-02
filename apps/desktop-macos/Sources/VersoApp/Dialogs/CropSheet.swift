import Observation
import SwiftUI
import VersoMetadata
import VersoSystem

/// The frame over a photo that a person crops. The shared core decides what it can be.
struct CropFrame: Decodable, Equatable, Sendable {
    /// From 0 to 1, in the rectangle that the photo fills before it turns.
    struct Area: Codable, Equatable, Sendable {
        var x = 0.0
        var y = 0.0
        var width = 1.0
        var height = 1.0
    }

    /// How a person moved a side, a corner or the middle of the frame.
    struct Drag: Encodable, Equatable, Sendable {
        /// -1 for the left side, 1 for the right one, 0 for neither.
        let across: Int
        /// -1 for the top, 1 for the bottom, 0 for neither.
        let down: Int
        let x: Double
        let y: Double
    }

    struct Request: Encodable, Sendable {
        let photoRatio: Double
        let degrees: Double
        let ratio: Double?
        var chosen: Area?
        var drag: Drag?
    }

    /// What to ask again when the photo turns: the frame then grows back.
    var chosen = Area()
    var frame = Area()
}

@MainActor
@Observable
final class CropModel {
    enum Proportions: CaseIterable {
        case free
        case original
        case square
        case fourByThree
        case threeByTwo
        case sixteenByNine

        /// The long side divided by the other one. `nil` follows the photo or nothing.
        var longRatio: Double? {
            switch self {
            case .free, .original: nil
            case .square: 1
            case .fourByThree: 4 / 3
            case .threeByTwo: 3 / 2
            case .sixteenByNine: 16 / 9
            }
        }

        var hasDirection: Bool { self != .free && self != .square }
    }

    static let largestAngle = 45.0

    let photo: MediaMetadataSummary
    private(set) var photoRatio = 1.0
    private(set) var crop = CropFrame()
    private(set) var isSaving = false
    private(set) var problem: String?

    var degrees = 0.0 { didSet { if degrees != oldValue { ask(crop.chosen) } } }
    var proportions = Proportions.free { didSet { if proportions != oldValue { ask(proportions == .free ? crop.frame : nil) } } }
    var isPortrait = false { didSet { if isPortrait != oldValue { ask(nil) } } }

    @ObservationIgnored private let photos: PhotoController
    /// The frame when the mouse went down.
    @ObservationIgnored private var start: CropFrame.Area?

    init(photo: MediaMetadataSummary, photos: PhotoController) {
        self.photo = photo
        self.photos = photos
    }

    /// The picture is upright: its own size tells its proportions.
    func show(width: Double, height: Double) {
        guard width > 0, height > 0 else { return }
        photoRatio = width / height
        isPortrait = photoRatio < 1
        ask(nil)
    }

    private var ratio: Double? {
        let long = proportions == .original ? max(photoRatio, 1 / photoRatio) : proportions.longRatio
        return long.map { isPortrait ? 1 / $0 : $0 }
    }

    /// Without `chosen`, the largest frame with these proportions.
    private func ask(_ chosen: CropFrame.Area?, drag: CropFrame.Drag? = nil) {
        let request = CropFrame.Request(
            photoRatio: photoRatio, degrees: degrees, ratio: ratio, chosen: chosen, drag: drag
        )
        if let answer = photos.frameCrop(request) { crop = answer }
    }

    /// `x` and `y` are how far the mouse went since it was pressed, as a share of the photo.
    func drag(_ across: Int, _ down: Int, x: Double, y: Double) {
        let start = start ?? crop.frame
        self.start = start
        ask(start, drag: .init(across: across, down: down, x: x, y: y))
    }

    func endDrag() { start = nil }

    func nudge(_ across: Int = 0, _ down: Int = 0, x: Double, y: Double) {
        drag(across, down, x: x, y: y)
        endDrag()
    }

    func reset() {
        degrees = 0
        proportions = .free
        isPortrait = photoRatio < 1
        ask(nil)
    }

    /// The whole photo as it is would only be a second copy.
    var canSave: Bool {
        let area = crop.frame
        return degrees != 0 || area.width < 0.9999 || area.height < 0.9999
    }

    /// Returns where the copy is.
    func save() async -> String? {
        isSaving = true
        defer { isSaving = false }
        do {
            return try await photos.saveCroppedCopy(of: photo.filePath, degrees: degrees, area: crop.frame)
        } catch {
            problem = error.localizedDescription
            return nil
        }
    }
}

/// Crops and straightens a copy of a photo.
struct CropSheet: View {
    @Bindable var model: CropModel
    let text: AppText
    let done: (String) -> Void
    let close: () -> Void
    @State private var picture: NSImage?

    var body: some View {
        SheetFrame(
            width: 760, confirm: text.saveCopy, canConfirm: picture != nil && model.canSave,
            busy: model.isSaving ? text.savingCopy : nil, text: text,
            action: {
                Task {
                    guard let path = await model.save() else { return }
                    close()
                    done(path)
                }
            },
            close: close
        ) {
            VStack(alignment: .leading, spacing: 12) {
                SheetTitle(title: text.cropTitle(model.photo.filename), note: text.cropNote).textStyle(.headline)
                stage.frame(height: 400).frame(maxWidth: .infinity)
                controls
                if let problem = model.problem { SheetProblem(message: problem) }
            }
            .padding([.horizontal, .top], 20)
            .padding(.bottom, 12)
        }
        .task {
            picture = await PhotoThumbnails.shared.load(model.photo, side: 1600)
            if let size = picture?.size { model.show(width: size.width, height: size.height) }
        }
    }

    @ViewBuilder
    private var stage: some View {
        if let picture {
            GeometryReader { place in
                let size = place.size.fitting(model.photoRatio)
                ZStack {
                    Image(nsImage: picture).resizable()
                        .rotationEffect(.degrees(model.degrees))
                        .frame(width: size.width, height: size.height)
                        .clipped()
                        .accessibilityHidden(true)
                    CropFrameView(model: model, size: size, text: text)
                }
                .frame(width: size.width, height: size.height)
                .position(x: place.size.width / 2, y: place.size.height / 2)
            }
        } else {
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private var controls: some View {
        HStack(spacing: 16) {
            Picker(text.proportions, selection: $model.proportions) {
                ForEach(CropModel.Proportions.allCases, id: \.self) { Text(text.title($0)).inMenu() }
            }
            .fixedSize()
            Picker(text.direction, selection: $model.isPortrait) {
                Text(text.landscape).inMenu().tag(false)
                Text(text.portrait).inMenu().tag(true)
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .fixedSize()
            .disabled(!model.proportions.hasDirection)
            Slider(value: $model.degrees, in: -CropModel.largestAngle...CropModel.largestAngle) {
                Text(text.straighten)
            }
            Text(text.degrees(model.degrees)).monospacedDigit().frame(width: 52, alignment: .trailing)
            Button(text.resetCrop, action: model.reset).disabled(!model.canSave)
        }
    }
}

extension CGSize {
    /// The largest size with these proportions that fits in this one.
    func fitting(_ ratio: Double) -> CGSize {
        guard ratio > 0, width > 0, height > 0 else { return .zero }
        return width / height > ratio ? CGSize(width: height * ratio, height: height) : CGSize(width: width, height: width / ratio)
    }
}

/// The frame itself: the mouse moves it, its sides and its corners. So do the arrow keys and VoiceOver.
private struct CropFrameView: View {
    private static let step = 0.01
    private static let sides: [(across: Int, down: Int)] = [
        (0, -1), (1, 0), (0, 1), (-1, 0), (-1, -1), (1, -1), (1, 1), (-1, 1),
    ]

    let model: CropModel
    let size: CGSize
    let text: AppText
    @FocusState private var isFocused: Bool

    private var frame: CGRect {
        let area = model.crop.frame
        return CGRect(
            x: area.x * size.width, y: area.y * size.height,
            width: area.width * size.width, height: area.height * size.height
        )
    }

    var body: some View {
        ZStack(alignment: .topLeading) {
            Path { path in
                path.addRect(CGRect(origin: .zero, size: size))
                path.addRect(frame)
            }
            .fill(.black.opacity(0.55), style: FillStyle(eoFill: true))
            .allowsHitTesting(false)
            thirds
            Rectangle()
                .fill(.clear)
                .contentShape(.rect)
                .frame(width: frame.width, height: frame.height)
                .focusable()
                .focused($isFocused)
                .focusEffectDisabled()
                .onKeyPress(keys: [.leftArrow, .rightArrow, .upArrow, .downArrow]) { press in
                    switch press.key {
                    case .leftArrow: model.nudge(x: -Self.step, y: 0)
                    case .rightArrow: model.nudge(x: Self.step, y: 0)
                    case .upArrow: model.nudge(x: 0, y: -Self.step)
                    default: model.nudge(x: 0, y: Self.step)
                    }
                    return .handled
                }
                .gesture(drag(0, 0))
                .accessibilityElement()
                .accessibilityLabel(text.cropFrame)
                .accessibilityValue(text.cropFrameSize(model.crop.frame.width, model.crop.frame.height))
                .accessibilityAction(named: text.moveLeft) { model.nudge(x: -Self.step, y: 0) }
                .accessibilityAction(named: text.moveRight) { model.nudge(x: Self.step, y: 0) }
                .accessibilityAction(named: text.moveUp) { model.nudge(x: 0, y: -Self.step) }
                .accessibilityAction(named: text.moveDown) { model.nudge(x: 0, y: Self.step) }
                .offset(x: frame.minX, y: frame.minY)
            ForEach(Self.sides.indices, id: \.self) { handle(Self.sides[$0].across, Self.sides[$0].down) }
        }
        .frame(width: size.width, height: size.height, alignment: .topLeading)
        .coordinateSpace(.named("crop"))
        .onAppear { isFocused = true }
    }

    /// Thin lines that help to compose, with a dark edge that shows on a light photo.
    private var thirds: some View {
        ZStack {
            Path { path in
                for third in 1...2 {
                    let share = Double(third) / 3
                    path.move(to: CGPoint(x: frame.minX + frame.width * share, y: frame.minY))
                    path.addLine(to: CGPoint(x: frame.minX + frame.width * share, y: frame.maxY))
                    path.move(to: CGPoint(x: frame.minX, y: frame.minY + frame.height * share))
                    path.addLine(to: CGPoint(x: frame.maxX, y: frame.minY + frame.height * share))
                }
            }
            .stroke(.white.opacity(0.5), lineWidth: 1)
            Path(frame).stroke(.black.opacity(0.5), lineWidth: 4)
            Path(frame).stroke(.white, lineWidth: 2)
        }
        .allowsHitTesting(false)
    }

    private func handle(_ across: Int, _ down: Int) -> some View {
        let isCorner = across != 0 && down != 0
        let width = across == 0 ? max(frame.width - 24, 12) : 20
        let height = down == 0 ? max(frame.height - 24, 12) : 20
        let center = CGPoint(
            x: frame.midX + frame.width / 2 * Double(across), y: frame.midY + frame.height / 2 * Double(down)
        )
        return Rectangle()
            .fill(.clear)
            .overlay {
                if isCorner {
                    Circle().fill(.white).overlay { Circle().stroke(.black.opacity(0.5)) }.frame(width: 11, height: 11)
                }
            }
            .frame(width: width, height: height)
            .contentShape(.rect)
            .gesture(drag(across, down))
            .accessibilityElement()
            .accessibilityLabel(text.cropSide(across, down))
            .accessibilityAdjustableAction { direction in
                // Outwards makes the photo larger.
                let step = direction == .increment ? Self.step : -Self.step
                model.nudge(across, down, x: step * Double(across), y: step * Double(down))
            }
            .position(center)
    }

    private func drag(_ across: Int, _ down: Int) -> some Gesture {
        DragGesture(minimumDistance: 1, coordinateSpace: .named("crop"))
            .onChanged { mouse in
                model.drag(
                    across, down, x: mouse.translation.width / size.width, y: mouse.translation.height / size.height
                )
            }
            .onEnded { _ in model.endDrag() }
    }
}
