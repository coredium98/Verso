import SwiftUI
import VersoMetadata
import VersoSystem

/// Without a chosen photo: what to do, and the faces that wait for a name.
struct NothingChosen: View {
    let faces: FaceReview
    let editor: PhotoEditor
    let text: AppText
    let quickLook: (String) -> Void

    var body: some View {
        if faces.groups.isEmpty, !faces.isAnalyzing {
            ContentUnavailableView {
                Label(text.nothingChosen, symbol: .photo)
            } description: {
                Text(text.nothingChosenNote)
            }
            .frame(maxHeight: .infinity)
        } else {
            Form {
                Section { Text(text.nothingChosenNote).foregroundStyle(.secondary) }
                Section {
                    FaceGroupRows(faces: faces, editor: editor, text: text, quickLook: quickLook)
                } header: {
                    HStack {
                        SectionTitle(text.facesToName)
                        Spacer()
                        if faces.isAnalyzing {
                            ProgressView().controlSize(.small).accessibilityLabel(text.lookingForFaces)
                        } else {
                            Button { faces.read(looksFirst: true) } label: { Image(symbol: .arrowClockwise) }
                                .buttonStyle(.borderless)
                                .help(text.lookAgain)
                                .accessibilityLabel(text.lookAgain)
                        }
                    }
                } footer: {
                    Text(text.facesStayHere).foregroundStyle(.secondary)
                }
            }
            .formStyle(.grouped)
        }
    }
}

/// The groups of faces, each with its question. The panel and the overview show them.
struct FaceGroupRows: View {
    let faces: FaceReview
    let editor: PhotoEditor
    let text: AppText
    let quickLook: (String) -> Void
    @State private var contact: NewContact?

    var body: some View {
        ForEach(faces.groups) { group in
            row(group)
            if group.id == faces.openID { review(group) }
        }
    }

    private func row(_ group: FaceGroup) -> some View {
        Button { faces.toggle(group) } label: {
            HStack {
                if let first = group.tiles.first?.lead { portrait(first, side: 36) }
                VStack(alignment: .leading) {
                    Text(group.personName.map(text.isIt) ?? text.whoIsIt)
                    Text(text.photoCount(group.photoCount)).textStyle(.callout).foregroundStyle(.secondary)
                }
                Spacer(minLength: 4)
                Image(symbol: group.id == faces.openID ? .chevronDown : .chevronRight)
                    .foregroundStyle(.secondary)
                    .accessibilityHidden(true)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(group.id == faces.openID ? .isSelected : [])
    }

    /// The faces of the open group, and who they are.
    @ViewBuilder private func review(_ group: FaceGroup) -> some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 52), spacing: 8)], spacing: 8) {
            ForEach(group.tiles) { tile in face(tile) }
        }
        if group.personName == nil {
            TextField(text.personName, text: typedName, prompt: Text(text.personName))
                .labelsHidden()
                .textFieldStyle(.roundedBorder)
                .onSubmit { Task { await faces.confirm() } }
            NameChoices(names: faces.names, text: text, choose: choose) { name in
                let face = group.tiles.first?.lead
                contact = NewContact(name: name, photo: face.map { ($0.filePath, $0.modifiedAtUnixMs, $0.faceRegion) })
            }
        }
        HStack {
            Button(group.personName == nil ? text.ignoreFaces : text.notThisPerson) { Task { await faces.reject() } }
                .disabled(editor.isBusy)
            Spacer()
            Button(text.confirm(faces.checked.count)) { Task { await faces.confirm() } }
                .mainButton()
                .disabled(!faces.canConfirm)
        }
        .controlSize(.small)
        .sheet(item: $contact) { contact in
            NewContactSheet(contact: contact, text: text) { name, isNew in
                choose(name)
                editor.say(text.contactReady(name, isNew: isNew))
            }
        }
    }

    private var typedName: Binding<String> {
        Binding {
            faces.name
        } set: { name in
            // The field also gives back a name that was just chosen.
            guard name != faces.name else { return }
            faces.name = name
            faces.names.look(for: name)
        }
    }

    private func choose(_ name: String) {
        faces.name = name
        faces.names.look(for: "")
    }

    private func face(_ tile: FaceGroup.Tile) -> some View {
        let isChecked = faces.checked.contains(tile.lead.id)
        return Button { faces.toggle(tile) } label: {
            portrait(tile.lead, side: 52)
                .opacity(isChecked ? 1 : 0.45)
                .overlay(alignment: .bottomTrailing) {
                    if isChecked {
                        Image(symbol: .checkmarkCircleFill)
                            .symbolRenderingMode(.palette)
                            .foregroundStyle(.white, .tint)
                    }
                }
                .overlay(alignment: .topTrailing) {
                    if tile.faces.count > 1 {
                        Text("×\(tile.faces.count)")
                            .textStyle(.caption2)
                            .padding(.horizontal, 4)
                            .background(.regularMaterial, in: .capsule)
                    }
                }
        }
        .buttonStyle(.plain)
        .help(help(tile))
        .accessibilityLabel(help(tile))
        .accessibilityAddTraits(isChecked ? .isSelected : [])
        .contextMenu {
            Button(text.openInQuickLook) { quickLook(tile.lead.filePath) }
            if tile.faces.count > 1 {
                Button(text.showEachCopy) {
                    QuickLookController.shared.compare(tile.faces.map(\.filePath), from: tile.lead.filePath)
                }
            }
            Button(text.selectAll, action: faces.checkAll)
        }
    }

    private func help(_ tile: FaceGroup.Tile) -> String {
        let names = tile.faces.map { $0.relativeFolder.isEmpty ? $0.filename : "\($0.relativeFolder)/\($0.filename)" }
        return ((tile.faces.count > 1 ? [text.copies(tile.faces.count)] : []) + names).joined(separator: "\n")
    }

    private func portrait(_ face: FaceToName, side: Double) -> some View {
        PhotoPicture(path: face.filePath, modified: face.modifiedAtUnixMs, side: side, face: face.faceRegion)
            .frame(width: side, height: side)
            .clipShape(.circle)
    }
}
