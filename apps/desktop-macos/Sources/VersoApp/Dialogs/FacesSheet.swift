import Observation
import SwiftUI
import VersoMetadata
import VersoSystem

/// The faces of one photo, while a person names them.
@MainActor
@Observable
final class FacesModel {
    /// A share of the width of the photo.
    static let sizes = 0.05...0.85
    private static let newSize = 0.14

    let photo: MediaMetadataSummary
    private(set) var faces: [FaceRegion]
    var selection: FaceRegion.ID?
    private(set) var isLooking = false
    /// The next click on the photo adds a face.
    var isAdding = false
    /// The faces that Verso found alone are not work to lose.
    private(set) var hasChanges = false
    /// Where each face was when the mouse was last up: its small picture waits for the end of a move.
    private(set) var resting: [FaceRegion.ID: FaceRegion] = [:]
    private(set) var photoRatio = 1.0

    @ObservationIgnored private let daemon: DaemonController
    @ObservationIgnored private var start: FaceRegion?

    /// `faces` also has the ones that the analysis found.
    init(photo: MediaMetadataSummary, faces: [FaceRegion], selection: FaceRegion.ID?, daemon: DaemonController) {
        self.photo = photo
        self.daemon = daemon
        self.faces = faces
        self.selection = selection ?? (faces.first { $0.name.isEmpty } ?? faces.first)?.id
        rest()
    }

    var selected: FaceRegion? { faces.first { $0.id == selection } }

    func show(width: Double, height: Double) {
        if width > 0, height > 0 { photoRatio = width / height }
    }

    /// Adds the faces that the photo does not have yet.
    func look() async {
        struct Request: Encodable, Sendable {
            let faces: [FaceRegion]
            let detected: [FaceRegion]
        }
        guard !isLooking else { return }
        isLooking = true
        defer { isLooking = false }
        let detected = await daemon.photos.detectFaces(in: photo.filePath)
        let all: [FaceRegion]? = try? await daemon.folders.ask("mergeFaces", Request(faces: faces, detected: detected))
        guard let all else { return }
        // What the person did in the meantime stays.
        let known = Set(faces.map(\.id))
        faces += all.filter { !known.contains($0.id) }
        selection = selection ?? faces.first?.id
        rest()
    }

    func add(x: Double, y: Double) {
        isAdding = false
        let face = FaceRegion(
            id: "manual-\(UUID().uuidString)", x: min(max(x, 0.05), 0.95), y: min(max(y, 0.05), 0.95),
            width: Self.newSize, height: min(Self.newSize * photoRatio, Self.sizes.upperBound), source: "manual"
        )
        faces.append(face)
        selection = face.id
        hasChanges = true
        rest()
    }

    func change(_ id: FaceRegion.ID, _ edit: (inout FaceRegion) -> Void) {
        guard let position = faces.firstIndex(where: { $0.id == id }) else { return }
        let before = faces[position]
        edit(&faces[position])
        if faces[position] != before { hasChanges = true }
    }

    func remove(_ id: FaceRegion.ID) {
        faces.removeAll { $0.id == id }
        if selection == id { selection = faces.first?.id }
        hasChanges = true
    }

    /// `x` and `y` are how far the mouse went since it was pressed, as a share of the photo.
    func move(_ id: FaceRegion.ID, x: Double, y: Double) {
        let start = begin(id)
        change(id) {
            $0.x = min(max(start.x + x, 0.04), 0.96)
            $0.y = min(max(start.y + y, 0.04), 0.96)
        }
    }

    /// The corner follows the mouse, and the face stays in the middle.
    func resize(_ id: FaceRegion.ID, x: Double, y: Double) {
        let start = begin(id)
        resize(id, to: start.width + 2 * max(x, y / photoRatio), like: start)
    }

    func resize(_ id: FaceRegion.ID, to width: Double) {
        if let face = faces.first(where: { $0.id == id }) { resize(id, to: width, like: face) }
    }

    private func resize(_ id: FaceRegion.ID, to width: Double, like face: FaceRegion) {
        guard face.width > 0, face.height > 0 else { return }
        let most = min(Self.sizes.upperBound, Self.sizes.upperBound * face.width / face.height)
        let width = min(max(width, Self.sizes.lowerBound), most)
        change(id) { ($0.width, $0.height) = (width, width * face.height / face.width) }
    }

    private func begin(_ id: FaceRegion.ID) -> FaceRegion {
        selection = id
        if let start, start.id == id { return start }
        let face = faces.first { $0.id == id } ?? FaceRegion(x: 0.5, y: 0.5, width: 0.1, height: 0.1)
        start = face
        return face
    }

    /// The mouse is up.
    func rest() {
        start = nil
        resting = Dictionary(faces.map { ($0.id, $0) }) { first, _ in first }
    }
}

/// Names the people of a photo, on the photo.
struct FacesSheet: View {
    @Environment(\.accessibilityReduceMotion) private var reducesMotion
    @Bindable var model: FacesModel
    let names: NameSearch
    let text: AppText
    let save: ([FaceRegion]) async -> Bool
    let close: () -> Void
    @State private var picture: NSImage?
    @State private var isSaving = false
    @State private var asksToDiscard = false
    @State private var contact: NewContact?
    @FocusState private var typedFace: FaceRegion.ID?

    var body: some View {
        SheetFrame(
            width: 880, confirm: text.save, canConfirm: model.hasChanges || model.faces != model.photo.faceRegions,
            busy: isSaving ? text.savingPhoto : nil, text: text, action: confirm,
            close: {
                if model.isAdding { return model.isAdding = false }
                if model.hasChanges { asksToDiscard = true } else { close() }
            }
        ) {
            HStack(alignment: .top, spacing: 0) {
                VStack(alignment: .leading, spacing: 12) {
                    SheetTitle(title: text.facesTitle(model.photo.filename), note: text.facesNote).textStyle(.headline)
                    stage.frame(height: 440)
                    HStack {
                        Toggle(text.addFace, isOn: $model.isAdding).toggleStyle(.button)
                        Button(text.lookForFaces) { Task { await model.look() } }.disabled(model.isLooking)
                        if model.isLooking {
                            ProgressView().controlSize(.small).accessibilityLabel(text.lookingForFaces)
                        } else if model.isAdding {
                            Text(text.clickFace).foregroundStyle(.secondary)
                        }
                    }
                }
                .padding([.leading, .top], 20)
                .padding(.bottom, 12)
                people.frame(width: 300, height: 540)
            }
        }
        .task {
            picture = await PhotoThumbnails.shared.load(model.photo, side: 1600)
            if let size = picture?.size { model.show(width: size.width, height: size.height) }
            if model.photo.faceRegions.isEmpty { await model.look() }
            // The person can type at once.
            typedFace = typedFace ?? model.selection
        }
        .onChange(of: typedFace) { _, face in
            if let face { model.selection = face }
            names.look(for: "")
        }
        .onChange(of: model.selection) { _, face in typedFace = face }
        .sheet(item: $contact) { contact in
            NewContactSheet(contact: contact, text: text) { name, _ in
                if let face = model.selection { model.change(face) { $0.name = name } }
                names.look(for: "")
            }
        }
        .confirmationDialog(text.discardFaces, isPresented: $asksToDiscard) {
            Button(text.discard, role: .destructive, action: close)
        }
    }

    private func confirm() {
        isSaving = true
        Task {
            if await save(model.faces) { close() } else { isSaving = false }
        }
    }

    // MARK: - The photo

    @ViewBuilder
    private var stage: some View {
        if let picture {
            GeometryReader { place in
                let size = place.size.fitting(model.photoRatio)
                ZStack(alignment: .topLeading) {
                    Image(nsImage: picture).resizable()
                        .accessibilityHidden(true)
                        .onTapGesture(coordinateSpace: .local) { point in
                            guard model.isAdding else { return }
                            model.add(x: point.x / size.width, y: point.y / size.height)
                        }
                    ForEach(Array(model.faces.enumerated()), id: \.element.id) { index, face in
                        FaceFrame(model: model, face: face, name: name(of: face, index), size: size, text: text)
                    }
                }
                .frame(width: size.width, height: size.height)
                .coordinateSpace(.named("faces"))
                .position(x: place.size.width / 2, y: place.size.height / 2)
            }
            .pointerStyle(isAdding: model.isAdding)
        } else {
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func name(of face: FaceRegion, _ index: Int) -> String {
        let name = face.name.trimmingCharacters(in: .whitespaces)
        return name.isEmpty ? text.unnamedFace(index + 1) : name
    }

    // MARK: - The names

    private var people: some View {
        ScrollViewReader { scroll in
            Form {
                if model.faces.isEmpty {
                    Text(model.isLooking ? text.lookingForFaces : text.noFaceFound).foregroundStyle(.secondary)
                }
                ForEach(Array(model.faces.enumerated()), id: \.element.id) { index, face in
                    Section { row(face, index) }.id(face.id)
                }
            }
            .formStyle(.grouped)
            .onChange(of: model.selection) { _, face in
                if let face { withAnimation(reducesMotion ? nil : .default) { scroll.scrollTo(face) } }
            }
        }
    }

    @ViewBuilder
    private func row(_ face: FaceRegion, _ index: Int) -> some View {
        HStack {
            PhotoPicture(
                path: model.photo.filePath, modified: model.photo.modifiedAtUnixMs, side: 36,
                face: model.resting[face.id] ?? face
            )
            .frame(width: 36, height: 36)
            .clipShape(.circle)
            .accessibilityHidden(true)
            TextField(text.unnamedFace(index + 1), text: Binding { face.name } set: { typed in
                guard typed != face.name else { return }
                model.change(face.id) { $0.name = typed }
                names.look(for: typed)
            }, prompt: Text(text.personName))
                .labelsHidden()
                .focused($typedFace, equals: face.id)
            Button { model.remove(face.id) } label: { Image(symbol: .xmarkCircleFill) }
                .buttonStyle(.borderless)
                .help(text.removeFace)
                .accessibilityLabel(text.removeFace)
        }
        if face.id == model.selection {
            NameChoices(names: names, text: text, choose: { name in
                model.change(face.id) { $0.name = name }
                names.look(for: "")
            }, create: { name in
                contact = NewContact(name: name, photo: (model.photo.filePath, model.photo.modifiedAtUnixMs, face))
            })
            Slider(
                value: Binding { face.width } set: { model.resize(face.id, to: $0) }, in: FacesModel.sizes
            ) {
                Text(text.faceSize)
            } onEditingChanged: { isMoving in
                if !isMoving { model.rest() }
            }
        }
    }
}

/// One face on the photo: the mouse moves it, and its corner changes its size.
private struct FaceFrame: View {
    let model: FacesModel
    let face: FaceRegion
    let name: String
    let size: CGSize
    let text: AppText

    private var isSelected: Bool { face.id == model.selection }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 6)
        ZStack {
            // White on a dark line: visible on every photo.
            shape.stroke(.black.opacity(0.5), lineWidth: isSelected ? 6 : 4)
            shape.stroke(isSelected ? AnyShapeStyle(.tint) : AnyShapeStyle(.white), lineWidth: isSelected ? 3 : 2)
        }
        .frame(width: face.width * size.width, height: face.height * size.height)
        .contentShape(.rect)
        .gesture(
            DragGesture(minimumDistance: 0, coordinateSpace: .named("faces"))
                .onChanged { mouse in
                    model.selection = face.id
                    if mouse.translation != .zero {
                        model.move(
                            face.id, x: mouse.translation.width / size.width, y: mouse.translation.height / size.height
                        )
                    }
                }
                .onEnded { _ in model.rest() }
        )
        .overlay(alignment: .bottomTrailing) { if isSelected { handle } }
        .overlay(alignment: .bottom) {
            Text(name).textStyle(.callout).lineLimit(1).fixedSize()
                .foregroundStyle(.white)
                .padding(.horizontal, 7).padding(.vertical, 2)
                .background(.black.opacity(0.7), in: .capsule)
                .offset(y: 26)
                .allowsHitTesting(false)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(name)
        .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
        .accessibilityAction { model.selection = face.id }
        .position(x: face.x * size.width, y: face.y * size.height)
    }

    private var handle: some View {
        Circle().fill(.white).overlay { Circle().stroke(.black.opacity(0.5)) }
            .frame(width: 12, height: 12)
            .padding(6)
            .contentShape(.rect)
            .offset(x: 12, y: 12)
            .gesture(
                DragGesture(minimumDistance: 1, coordinateSpace: .named("faces"))
                    .onChanged { mouse in
                        model.resize(
                            face.id, x: mouse.translation.width / size.width, y: mouse.translation.height / size.height
                        )
                    }
                    .onEnded { _ in model.rest() }
            )
    }
}

extension View {
    /// A cross, while the next click adds something.
    @ViewBuilder
    fileprivate func pointerStyle(isAdding: Bool) -> some View {
        if #available(macOS 15, *) { pointerStyle(isAdding ? .rectSelection : nil) } else { self }
    }
}
