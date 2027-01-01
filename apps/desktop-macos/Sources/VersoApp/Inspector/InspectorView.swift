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
                    Section { PictureHeader(inspector: inspector, text: text, run: run, canRun: canRun) }
                    if !inspector.pictures.isEmpty {
                        Section { VoiceRow(inspector: inspector, text: text) }
                    }
                    Notes(inspector: inspector, text: text)
                    DateSection(inspector: inspector, text: text, quickLook: quickLook)
                    PlaceSection(inspector: inspector, text: text)
                    PeopleSection(inspector: inspector, text: text)
                    StorySection(inspector: inspector, text: text)
                }
                .formStyle(.grouped)
                Divider()
                ApplyBar(inspector: inspector, text: text)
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

    private static let side = 250.0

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
                Text(inspector.single?.filename ?? text.chosenCount(inspector.photos.count))
                    .font(.headline)
                    .lineLimit(2)
                    .truncationMode(.middle)
                    .textSelection(.enabled)
                Spacer(minLength: 4)
                if !inspector.isBesideLargePhoto {
                    Button(action: inspector.deselect) { Image(symbol: .xmarkCircleFill).foregroundStyle(.secondary) }
                        .buttonStyle(.borderless)
                        .help(text.deselect)
                        .accessibilityLabel(text.deselect)
                }
            }
            if let details { Text(details).font(.callout).foregroundStyle(.secondary).textSelection(.enabled) }
            if !inspector.pictures.isEmpty {
                HStack {
                    StarRating(stars: inspector.stars, text: text, rate: inspector.rate)
                    Spacer()
                    Button(action: inspector.toggleFavorite) {
                        Image(symbol: isFavorite ? .heartFill : .heart)
                    }
                    .help(isFavorite ? text.removeFavorite : text.toggleFavorite)
                    .accessibilityLabel(isFavorite ? text.removeFavorite : text.toggleFavorite)
                    tools
                }
                .buttonStyle(.borderless)
                .disabled(inspector.editor.isBusy)
            }
        }
    }

    private var isFavorite: Bool { inspector.stars == PhotoDescription.mostStars }

    /// The size of the picture, of the file, and the folder.
    private var details: String? {
        guard let photo = inspector.single else { return nil }
        let size = photo.pixelWidth.flatMap { width in photo.pixelHeight.map { "\(width) × \($0)" } }
        let bytes = photo.fileSizeBytes.formatted(.byteCount(style: .file).locale(text.locale))
        let folder = photo.relativeFolder.isEmpty ? nil : photo.relativeFolder
        return [size, bytes, folder].compactMap { $0 }.joined(separator: " · ")
    }

    private var tools: some View {
        Menu {
            Button(text.tagFaces(inspector.single?.faceRegions.count ?? 0)) { run(.tagFaces) }.disabled(!canRun(.tagFaces))
            Divider()
            Button(text.rotateLeft) { inspector.rotate(degreesClockwise: 270) }
            Button(text.rotateRight) { inspector.rotate(degreesClockwise: 90) }
            Button(text.cropPhoto) { run(.crop) }.disabled(!canRun(.crop))
            Divider()
            Button(text.restoreColors) { run(.restoreColors) }.disabled(!canRun(.restoreColors))
            Button(text.splitScan) { run(.splitScan) }.disabled(!canRun(.splitScan))
        } label: {
            Image(symbol: .sliderHorizontal)
        }
        .menuStyle(.borderlessButton)
        .fixedSize()
        .help(text.moreTools)
        .accessibilityLabel(text.moreTools)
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
                    .font(.callout)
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
                            .font(.callout)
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
        Section(text.place) {
            CurrentValue(value: inspector.place, text: text)
            PlaceField(
                typed: $inspector.typedPlace, chosen: inspector.fields.place?.chosen, places: inspector.places, text: text,
                choose: inspector.choose, clear: inspector.clearPlace
            )
            if let event = inspector.proposedEventPlace {
                Proposal(label: text.eventPlace(event), choices: event.place.choices.map { choice in
                    let place = choice.suggestion
                    return .init(title: "\(place.shortLabel) · \(text.photoCount(choice.photoCount))") { inspector.choose(place) }
                })
            } else if let place = inspector.neighborPlace {
                Proposal(label: text.neighborSays, value: place.label, choices: [
                    .init(title: text.use) { inspector.choose(place) },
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
    let text: AppText
    let choose: (PlaceSuggestion) -> Void
    let clear: () -> Void

    var body: some View {
        if let chosen {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(chosen.label).fontWeight(.medium)
                    Text(details(chosen)).font(.callout).foregroundStyle(.secondary)
                }
                Spacer(minLength: 4)
                Button(action: clear) { Image(symbol: .xmarkCircleFill).foregroundStyle(.secondary) }
                    .buttonStyle(.borderless)
                    .help(text.removePlace)
                    .accessibilityLabel(text.removePlace)
            }
        } else {
            TextField(text.place, text: $typed, prompt: Text(text.placePrompt))
                .labelsHidden()
                .textFieldStyle(.roundedBorder)
            if !typed.isEmpty {
                ForEach(places.found) { place in
                    Button { choose(place) } label: {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(place.label)
                            Text(text.source(of: place)).font(.callout).foregroundStyle(.secondary)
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
                Text(text.placeNotFound).font(.callout).foregroundStyle(.secondary)
            }
        case .failed:
            Text(text.placeSearchFailed).font(.callout)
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
    @State private var contact: NewContact?

    var body: some View {
        Section(text.people) {
            TextField(text.people, text: $inspector.typedPeople, prompt: prompt, axis: .vertical)
                .labelsHidden()
                .textFieldStyle(.roundedBorder)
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

    private var prompt: Text {
        if case let .mixed(count, all) = inspector.people { return Text(text.severalValues(count, of: all)) }
        return Text(text.peoplePrompt)
    }
}

private struct StorySection: View {
    @Bindable var inspector: PhotoInspector
    let text: AppText

    var body: some View {
        Section {
            TextField(text.story, text: $inspector.typedCaption, prompt: prompt, axis: .vertical)
                .labelsHidden()
                .lineLimit(3...12)
                .textFieldStyle(.roundedBorder)
            if let found = inspector.textOnBack {
                proposal(found, text.textOnBack)
            } else if let found = inspector.proposedCaption {
                proposal(found, text.suggestedCaption)
            }
            DescriptionRow(inspector: inspector, describer: inspector.describer, text: text)
        } header: {
            Text(text.story)
        } footer: {
            if inspector.photos.count > 1 { Text(text.emptyFieldsNote).foregroundStyle(.secondary) }
        }
    }

    private var prompt: Text {
        if case let .mixed(count, all) = inspector.caption { return Text(text.severalValues(count, of: all)) }
        return Text(text.storyPrompt)
    }

    private func proposal(_ found: PhotoSuggestions.Caption, _ label: String) -> some View {
        Proposal(
            label: label, value: found.caption,
            choices: [.init(title: text.insert) { inspector.typedCaption = found.caption }],
            refuse: .init(title: text.dismiss) { inspector.refuse(found.dismissKey) }
        )
    }
}

private struct ApplyBar: View {
    let inspector: PhotoInspector
    let text: AppText

    var body: some View {
        VStack(spacing: 8) {
            if !inspector.fields.isEmpty {
                HStack {
                    Label(text.unsaved, symbol: .pencil).foregroundStyle(.secondary)
                    Spacer()
                    Button(text.discard, action: inspector.discard).buttonStyle(.borderless)
                }
                .font(.callout)
            }
            HStack {
                Button { Task { await inspector.apply(thenNext: false) } } label: {
                    Text(text.apply(inspector.photos.count)).fixedSize()
                }
                Button { Task { await inspector.apply(thenNext: true) } } label: {
                    Text(text.applyAndNext).frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .keyboardShortcut(.return, modifiers: .command)
                .help("\(text.applyAndNext) (⌘↩)")
            }
            .disabled(!inspector.canApply)
        }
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
