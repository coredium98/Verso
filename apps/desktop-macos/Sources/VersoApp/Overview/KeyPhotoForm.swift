import SwiftUI
import VersoMetadata

/// One photo at a time: when, where? Its event opens after the answer. Then comes the next photo.
struct KeyPhotoForm: View {
    let key: KeyPhoto
    let overview: FolderOverviewModel
    let text: AppText
    let quickLook: (String) -> Void
    @State private var chosen: String?
    @State private var fields = DraftFields()

    private var shown: String { chosen ?? key.filePath }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Button { quickLook(shown) } label: {
                PhotoPicture(path: shown, modified: overview.modified(shown), side: 420, mode: .fit)
                    .frame(maxWidth: .infinity)
                    .frame(height: 260)
            }
            .buttonStyle(.plain)
            .help(PhotoSamples.name(shown))
            .accessibilityLabel(PhotoSamples.name(shown))
            ScrollView(.horizontal) {
                HStack(spacing: 6) { ForEach(key.event.filePaths, id: \.self, content: small) }.padding(2)
            }
            .scrollIndicators(.never)
            Text(text.otherPhotosHint).font(.callout).foregroundStyle(.secondary)
        }
        VStack(alignment: .leading, spacing: 2) {
            Text(text.keyPhotoReason(key)).fontWeight(.medium)
            Text(text.clues(key.event.clues)).font(.callout).foregroundStyle(.secondary)
        }
        .fixedSize(horizontal: false, vertical: true)
        if key.missesDate {
            DateField(typed: typedDate, answer: overview.dates.answer, text: text)
                .onAppear { overview.dates.read(fields.date ?? "") }
        }
        if key.missesPlace {
            PlaceField(
                typed: typedPlace, chosen: fields.place?.chosen, places: overview.places, text: text,
                choose: choose, clear: { fields.place = nil }
            )
        }
        HStack {
            Button(text.iDoNotKnow) { overview.giveUp(on: key) }.disabled(overview.isBusy)
            Spacer()
            Button(text.saveAndContinue) { overview.answer(key, for: shown, with: fields) }
                .buttonStyle(.borderedProminent)
                .disabled(overview.isBusy || fields.patch == nil || !overview.dates.answer.canSave)
        }
    }

    private var typedDate: Binding<String> {
        Binding {
            fields.date ?? ""
        } set: { date in
            fields.date = date.isEmpty ? nil : date
            overview.dates.read(date)
        }
    }

    private var typedPlace: Binding<String> {
        Binding {
            fields.place?.query ?? ""
        } set: { place in
            guard place != fields.place?.query ?? "" else { return }
            fields.place = place.isEmpty ? nil : DraftPlace(query: place)
            overview.places.look(for: place, language: text.languageCode)
        }
    }

    private func choose(_ place: PlaceSuggestion) {
        fields.place = DraftPlace(place)
        overview.places.look(for: "", language: text.languageCode)
    }

    private func small(_ path: String) -> some View {
        Button { chosen = path } label: {
            PhotoPicture(path: path, modified: overview.modified(path), side: 48)
                .frame(width: 48, height: 48)
                .clipShape(.rect(cornerRadius: 4))
                .overlay {
                    if path == shown { RoundedRectangle(cornerRadius: 4).strokeBorder(.tint, lineWidth: 3) }
                }
        }
        .buttonStyle(.plain)
        .disabled(overview.isBusy)
        .help(PhotoSamples.name(path))
        .accessibilityLabel(PhotoSamples.name(path))
        .accessibilityAddTraits(path == shown ? .isSelected : [])
    }
}
