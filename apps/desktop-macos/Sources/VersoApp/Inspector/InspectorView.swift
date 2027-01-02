import SwiftUI
import VersoMetadata
import VersoSystem

/// The panel beside the photos: the details of the chosen ones, and the fields that change them.
struct InspectorView: View {
    let inspector: PhotoInspector
    let model: WindowModel
    let run: (PhotoAction) -> Void
    let canRun: (PhotoAction) -> Bool
    let quickLook: (String) -> Void
    let rename: (MediaMetadataSummary, String) -> Void
    /// Names the people of the photo, from this face.
    let nameFaces: (FaceRegion?) -> Void

    var body: some View {
        let text = model.text
        VStack(spacing: 0) {
            if let scene = inspector.similar {
                SimilarSceneBanner(scene: scene, inspector: inspector, text: text)
                Divider()
            }
            if inspector.photos.isEmpty {
                NothingChosen(faces: inspector.faces, editor: inspector.editor, text: text, quickLook: quickLook)
            } else {
                Form {
                    Section { PictureHeader(inspector: inspector, text: text, run: run, canRun: canRun, rename: rename) }
                    Notes(inspector: inspector, text: text)
                    CaptionSection(inspector: inspector, text: text)
                    DateSection(inspector: inspector, text: text, quickLook: quickLook)
                    PlaceSection(inspector: inspector, text: text)
                    PeopleSection(inspector: inspector, text: text, nameFaces: canRun(.tagFaces) ? nameFaces : nil)
                    FileSection(inspector: inspector, text: text)
                }
                .formStyle(.grouped)
                Divider()
                if inspector.photos.count > 1 {
                    ApplyBar(inspector: inspector, text: text)
                } else {
                    NextBar(inspector: inspector, text: text)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// The picture, its name and what can be done with it.
private struct PictureHeader: View {
    let inspector: PhotoInspector
    let text: AppText
    let run: (PhotoAction) -> Void
    let canRun: (PhotoAction) -> Bool
    let rename: (MediaMetadataSummary, String) -> Void

    private static let side = 250.0
    /// The photo whose name is being changed.
    @State private var renamed: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let photo = inspector.single, !inspector.isBesideLargePhoto {
                Button { run(.open) } label: {
                    PhotoPicture(path: photo.filePath, modified: photo.modifiedAtUnixMs, side: Self.side * 1.4, mode: .fit)
                        .frame(maxWidth: .infinity, minHeight: 90, maxHeight: 200)
                        .clipShape(.rect(cornerRadius: 6))
                }
                .buttonStyle(.plain)
                .help(text.openPhoto)
                .accessibilityLabel(text.openPhoto)
            }
            HStack(alignment: .firstTextBaseline) {
                title.textStyle(.headline)
                Spacer(minLength: 4)
                if !inspector.isBesideLargePhoto {
                    Button(action: inspector.deselect) { Image(symbol: .xmarkCircleFill).foregroundStyle(.secondary) }
                        .buttonStyle(.borderless)
                        .help(text.deselect)
                        .accessibilityLabel(text.deselect)
                }
            }
            // In large, the toolbar has them.
            if !inspector.pictures.isEmpty, !inspector.isBesideLargePhoto {
                HStack(spacing: 18) {
                    ForEach(PhotoAction.tools, id: \.self, content: tool)
                }
                .buttonStyle(.borderless)
            }
        }
    }

    private func tool(_ action: PhotoAction) -> some View {
        let isOn = action == .toggleFavorite && inspector.stars == PhotoDescription.mostStars
        return Button { run(action) } label: {
            if let symbol = isOn ? .heartFill : action.symbol { Image(symbol: symbol).imageScale(.large) }
        }
        .help(isOn ? text.removeFavorite : action.hint(text))
        .accessibilityLabel(isOn ? text.removeFavorite : action.title(text))
        .disabled(!canRun(action))
    }

    /// A click on the name changes it.
    @ViewBuilder private var title: some View {
        if let photo = inspector.single, renamed == photo.filePath {
            NameInPlace(label: text.newName, current: (photo.filename as NSString).deletingPathExtension) { name in
                guard renamed == photo.filePath else { return }
                renamed = nil
                let name = name?.trimmingCharacters(in: .whitespaces) ?? ""
                if !name.isEmpty, name != (photo.filename as NSString).deletingPathExtension { rename(photo, name) }
            }
        } else if let photo = inspector.single {
            Button { renamed = photo.filePath } label: {
                Text(photo.filename).lineLimit(2).truncationMode(.middle).multilineTextAlignment(.leading)
            }
            .buttonStyle(.plain)
            .disabled(!canRun(.rename))
            .help(text.renamePhoto)
        } else {
            Text(text.chosenCount(inspector.photos.count))
        }
    }
}

/// What few people look for: the stars, the size and the folder. Closed until someone opens it.
private struct FileSection: View {
    let inspector: PhotoInspector
    let text: AppText
    @AppStorage("ShowsFileDetails") private var isOpen = false

    var body: some View {
        Section {
            DisclosureGroup(text.fileDetails, isExpanded: $isOpen) {
                if !inspector.pictures.isEmpty {
                    LabeledContent(text.rating) { StarRating(stars: inspector.stars, text: text, rate: inspector.rate) }
                        .disabled(inspector.editor.isBusy)
                }
                if let photo = inspector.single {
                    if let width = photo.pixelWidth, let height = photo.pixelHeight {
                        LabeledContent(text.dimensions, value: "\(width) × \(height)")
                    }
                    LabeledContent(
                        text.fileSize, value: photo.fileSizeBytes.formatted(.byteCount(style: .file).locale(text.locale))
                    )
                    if let device = photo.device { LabeledContent(text.device, value: device) }
                    if !photo.relativeFolder.isEmpty {
                        LabeledContent(text.folder) { Text(photo.relativeFolder).textSelection(.enabled) }
                    }
                }
            }
        }
    }
}

/// The story speaks of details that the photo already had: nothing is replaced without the person.
private struct StoryQuestions: View {
    let inspector: PhotoInspector
    let text: AppText

    var body: some View {
        let story = inspector.storyChoices
        if story.caption != nil {
            Proposal(
                label: text.storyCompletedCaption,
                choices: [
                    .init(title: text.useStoryOnly, choose: inspector.useStoryOnly),
                    .init(title: text.keepCaptionFromBefore, choose: inspector.keepCaptionFromBefore),
                ]
            )
        }
        if let date = story.date {
            Proposal(
                label: text.storySaysDate, value: date,
                choices: [.init(title: text.replaceDate, choose: inspector.useStoryDate)],
                refuse: .init(title: text.dismiss, choose: inspector.ignoreStoryDate)
            )
        }
        if let place = story.place {
            Proposal(
                label: text.storySaysPlace, value: place.label,
                choices: [.init(title: text.replacePlace, choose: inspector.useStoryPlace)],
                refuse: .init(title: text.dismiss, choose: inspector.ignoreStoryPlace)
            )
        }
    }
}

/// Tells the story of a photo aloud, and plays the voice that stays beside it.
private struct VoiceRow: View {
    let inspector: PhotoInspector
    let text: AppText

    var body: some View {
        let recorder = inspector.recorder
        VStack(alignment: .leading, spacing: 8) {
            Button(action: recorder.toggle) {
                Label(recorder.isListening ? text.stopListening : text.tellStory, symbol: recorder.isListening ? .stopFill : .mic)
            }
            if recorder.isListening {
                Text(recorder.transcript.isEmpty ? hint(recorder) : recorder.transcript)
                    .textStyle(.callout)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            } else if recorder.voicePath != nil {
                HStack {
                    Button(action: recorder.play) { Image(symbol: recorder.isPlaying ? .pauseFill : .playFill) }
                        .help(recorder.isPlaying ? text.pauseVoice : text.playVoice)
                        .accessibilityLabel(recorder.isPlaying ? text.pauseVoice : text.playVoice)
                    if recorder.duration > 0 {
                        Slider(
                            value: Binding { min(recorder.position, recorder.duration) } set: { recorder.move(to: $0) },
                            in: 0...recorder.duration
                        ) { Text(text.voicePosition) }
                            .labelsHidden()
                            .controlSize(.mini)
                            .accessibilityValue(time(recorder.position))
                        Text("\(time(recorder.position)) / \(time(recorder.duration))")
                            .textStyle(.callout)
                            .monospacedDigit()
                            .foregroundStyle(.secondary)
                    } else {
                        Text(text.playVoice)
                        Spacer()
                    }
                    Button(action: inspector.removeVoice) { Image(symbol: .trash) }
                        .help(text.removeVoice)
                        .accessibilityLabel(text.removeVoice)
                }
                .buttonStyle(.borderless)
            }
            if !recorder.isListening, !inspector.fields.isEmpty { StoryQuestions(inspector: inspector, text: text) }
        }
    }

    private func hint(_ recorder: StoryRecorder) -> String {
        if recorder.isStarting { return text.preparingMicrophone }
        guard recorder.keepsVoice else { return text.speakNaturally }
        return "\(text.speakNaturally) \(recorder.voicePath == nil ? text.voiceWillStay : text.voiceWillReplace)"
    }

    private func time(_ seconds: Double) -> String {
        Duration.seconds(seconds).formatted(.time(pattern: .minuteSecond))
    }
}

/// What the person may want to do before the fields.
private struct Notes: View {
    let inspector: PhotoInspector
    let text: AppText

    var body: some View {
        if let group = inspector.waitingGroup {
            Section {
                Proposal(
                    label: text.waitingText(group.filePaths.count),
                    choices: [.init(title: text.chooseThem) { inspector.choose(group) }]
                )
            }
        }
        if let rotation = inspector.rotation {
            Section {
                Proposal(
                    label: text.suggestedRotation(rotation.degrees),
                    choices: [.init(title: text.rotate) { inspector.rotate(degreesClockwise: rotation.degrees) }],
                    refuse: .init(title: text.dismiss) { inspector.refuse(rotation.dismissKey) }
                )
            }
        }
        if inspector.lastSaved != nil {
            Section { Button(text.useLastSaved, action: inspector.useLastSaved) }
        }
    }
}

private struct PlaceSection: View {
    @Bindable var inspector: PhotoInspector
    let text: AppText

    var body: some View {
        Section(title: text.place) {
            PlaceField(
                typed: $inspector.typedPlace, chosen: inspector.fields.place?.chosen, places: inspector.places,
                prompt: inspector.place.prompt(text.placePrompt, text), text: text,
                choose: inspector.choose, clear: inspector.clearPlace, save: inspector.save
            )
            if let event = inspector.proposedEventPlace {
                Proposal(label: text.eventPlace(event), choices: event.place.choices.map { choice in
                    let place = choice.suggestion
                    return .init(title: "\(place.shortLabel) · \(text.photoCount(choice.photoCount))") { inspector.choose(place) }
                })
            } else if let place = inspector.neighborPlace {
                Proposal(label: text.neighborSays, value: place.label, choices: [
                    .init(title: text.usePlace) { inspector.choose(place) },
                ])
            }
        }
    }
}

/// A place to look for, or the one that was chosen.
struct PlaceField: View {
    @Binding var typed: String
    let chosen: PlaceSuggestion?
    let places: PlaceSearch
    var prompt: String?
    let text: AppText
    let choose: (PlaceSuggestion) -> Void
    let clear: () -> Void
    var save: () -> Void = {}

    var body: some View {
        if let chosen {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(chosen.label).fontWeight(.medium)
                    Text(details(chosen)).textStyle(.callout).foregroundStyle(.secondary)
                }
                Spacer(minLength: 4)
                Button(action: clear) { Image(symbol: .xmarkCircleFill).foregroundStyle(.secondary) }
                    .buttonStyle(.borderless)
                    .help(text.removePlace)
                    .accessibilityLabel(text.removePlace)
            }
        } else {
            TextField(text.place, text: $typed, prompt: Text(prompt ?? text.placePrompt))
                .labelsHidden()
                .textFieldStyle(.roundedBorder)
                .saves(save)
            if !typed.isEmpty {
                ForEach(places.found) { place in
                    Button { choose(place) } label: {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(place.label)
                            Text(text.source(of: place)).textStyle(.callout).foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                }
                online
            }
        }
    }

    /// The person decides when the text leaves the Mac.
    @ViewBuilder private var online: some View {
        switch places.online {
        case .unavailable: EmptyView()
        case .available: askOnline
        case .searching:
            HStack(spacing: 6) {
                ProgressView().controlSize(.small)
                Text(text.searchingPlaces).foregroundStyle(.secondary)
            }
        case .done:
            if !places.found.contains(where: { $0.source == .openstreetmap }) {
                Text(text.placeNotFound).textStyle(.callout).foregroundStyle(.secondary)
            }
        case .failed:
            Text(text.placeSearchFailed).textStyle(.callout)
            askOnline
        }
    }

    private var askOnline: some View {
        Button(text.searchPlacesOnline, symbol: .magnifyingglass) { places.lookOnline(language: text.languageCode) }
            .help(text.searchPlacesOnlineNote)
    }

    private func details(_ place: PlaceSuggestion) -> String {
        let position = place.gps.map { String(format: "%.4f, %.4f", $0.latitude, $0.longitude) }
        return [text.source(of: place), position].compactMap { $0 }.joined(separator: " · ")
    }
}

private struct PeopleSection: View {
    @Bindable var inspector: PhotoInspector
    let text: AppText
    /// Nothing for several photos, or for a video.
    let nameFaces: ((FaceRegion?) -> Void)?
    @State private var contact: NewContact?

    var body: some View {
        Section(title: text.people) {
            if let photo = inspector.single, let nameFaces {
                if !inspector.portraits.isEmpty {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 64), spacing: 8, alignment: .top)], spacing: 10) {
                        ForEach(inspector.portraits) { face in
                            FaceButton(face: face, photo: photo, text: text) { nameFaces(face) }
                        }
                    }
                }
                Button(text.tagFaces, symbol: .personCropSquare) { nameFaces(nil) }
            }
            TextField(
                text.people, text: $inspector.typedPeople,
                prompt: Text(inspector.people.prompt(text.peoplePrompt, text)), axis: .vertical
            )
                .labelsHidden()
                .textFieldStyle(.roundedBorder)
                .saves(inspector.save)
            NameChoices(names: inspector.names, text: text, choose: inspector.choose) { name in
                contact = NewContact(name: name)
            }
        }
        .sheet(item: $contact) { contact in
            NewContactSheet(contact: contact, text: text) { name, isNew in
                inspector.choose(name)
                inspector.editor.say(text.contactReady(name, isNew: isNew))
            }
        }
    }
}

/// Someone on the photo. A click names them, or changes their name.
private struct FaceButton: View {
    let face: FaceRegion
    let photo: MediaMetadataSummary
    let text: AppText
    let name: () -> Void

    private static let side = 48.0

    var body: some View {
        Button(action: name) {
            VStack(spacing: 4) {
                PhotoPicture(path: photo.filePath, modified: photo.modifiedAtUnixMs, side: Self.side, face: face)
                    .frame(width: Self.side, height: Self.side)
                    .clipShape(.circle)
                if face.name.isEmpty {
                    Text(text.addName).foregroundStyle(.tint)
                } else {
                    Text(face.name)
                }
            }
            .textStyle(.callout)
            .lineLimit(2)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .help(face.name.isEmpty ? text.whoIsIt : face.name)
        .accessibilityLabel(face.name.isEmpty ? text.whoIsIt : face.name)
    }
}

/// What the photo tells, typed or said aloud.
private struct CaptionSection: View {
    @Bindable var inspector: PhotoInspector
    let text: AppText

    var body: some View {
        Section {
            TextField(
                text.story, text: $inspector.typedCaption,
                prompt: Text(inspector.caption.prompt(text.storyPrompt, text)), axis: .vertical
            )
                .labelsHidden()
                .lineLimit(2...12)
                .textFieldStyle(.roundedBorder)
                .saves(inspector.save)
            if !inspector.pictures.isEmpty { VoiceRow(inspector: inspector, text: text) }
            if let found = inspector.textOnBack {
                proposal(found, text.textOnBack)
            } else if let found = inspector.proposedCaption {
                proposal(found, text.suggestedCaption)
            }
            DescriptionRow(inspector: inspector, describer: inspector.describer, text: text)
        } header: {
            SectionTitle(text.story)
        } footer: {
            if inspector.photos.count > 1 { Text(text.emptyFieldsNote).foregroundStyle(.secondary) }
        }
    }

    private func proposal(_ found: PhotoSuggestions.Caption, _ label: String) -> some View {
        Proposal(
            label: label, value: found.caption,
            choices: [.init(title: text.useCaption) { inspector.use(caption: found.caption) }],
            refuse: .init(title: text.dismiss) { inspector.refuse(found.dismissKey) }
        )
    }
}

/// What is typed for several photos waits here: the button says how many it changes.
private struct ApplyBar: View {
    let inspector: PhotoInspector
    let text: AppText

    var body: some View {
        HStack {
            if !inspector.fields.isEmpty { Button(text.cancel, action: inspector.discard) }
            Button { Task { await inspector.apply() } } label: {
                Text(text.save(inspector.fields, in: inspector.photos.count)).frame(maxWidth: .infinity)
            }
            .mainButton()
            .keyboardShortcut(.return, modifiers: .command)
            .disabled(!inspector.canApply)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
    }
}

/// One photo is already saved: only the way to the next one is left.
private struct NextBar: View {
    let inspector: PhotoInspector
    let text: AppText

    var body: some View {
        Button(action: inspector.goToNext) { Text(text.nextPhoto).frame(maxWidth: .infinity) }
            .keyboardShortcut(.return, modifiers: .command)
            .help("\(text.nextPhoto) (⌘↩)")
            .disabled(!inspector.canGoToNext)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
    }
}

/// After a save: the photos of the same scene that miss the same detail.
private struct SimilarSceneBanner: View {
    let scene: SimilarScene
    let inspector: PhotoInspector
    let text: AppText

    var body: some View {
        Proposal(
            label: text.similarPhotos(scene.filePaths.count), value: scene.label.isEmpty ? nil : scene.label,
            choices: [.init(title: text.applyToSimilar(scene.filePaths.count)) {
                Task { await inspector.applyToSimilar() }
            }],
            refuse: .init(title: text.dismiss, choose: inspector.dismissSimilar)
        )
        .disabled(inspector.editor.isBusy)
        .padding(16)
    }
}
