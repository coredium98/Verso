import AppKit
import SwiftUI
import VersoMetadata

/// A small picture of a photo, or of a face in it.
struct PhotoPicture: View {
    let path: String
    let modified: Int64
    /// In points.
    let side: Double
    var face: FaceRegion?
    var mode = ContentMode.fill
    @State private var picture: NSImage?
    @Environment(\.displayScale) private var scale

    private var crop: String? {
        face.map { face in
            [face.x, face.y, face.width, face.height].map { String(format: "%.4f", $0) }.joined(separator: ",")
        }
    }

    var body: some View {
        ZStack {
            if let picture {
                Image(nsImage: picture).resizable().aspectRatio(contentMode: mode)
            } else {
                Rectangle().fill(.quaternary)
            }
        }
        .task(id: [path, String(modified), crop ?? ""]) {
            let loaded = await PhotoThumbnails.shared.load(
                path: path, modified: modified, side: Int(side * scale), crop: crop
            )
            if !Task.isCancelled { picture = loaded }
        }
    }
}

/// Something that Verso proposes. The person checks it, then uses it or not.
struct Proposal: View {
    struct Choice: Identifiable {
        let title: String
        let choose: () -> Void
        var id: String { title }
    }

    let label: String
    var value: String?
    var note: String?
    let choices: [Choice]
    /// Without it, the proposal is not remembered when it is refused.
    var refuse: Choice?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            VStack(alignment: .leading, spacing: 2) {
                Text(label).textStyle(.callout).foregroundStyle(.secondary)
                if let value { Text(value).fontWeight(.medium).textSelection(.enabled) }
                if let note { Text(note).textStyle(.callout).foregroundStyle(.secondary) }
            }
            .fixedSize(horizontal: false, vertical: true)
            HStack {
                ForEach(choices) { Button($0.title, action: $0.choose) }
                if let refuse {
                    Button(refuse.title, action: refuse.choose).buttonStyle(.borderless)
                }
            }
            .controlSize(.small)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
    }
}

extension SharedValue {
    /// What an empty field says: that the photos do not have the same value, or how to fill it.
    func prompt(_ hint: String, _ text: AppText) -> String {
        if case let .mixed(count, all) = self { text.severalValues(count, of: all) } else { hint }
    }
}

extension View {
    /// Saves what the person typed on Return and when another field or another window takes the keys.
    func saves(_ save: @escaping () -> Void) -> some View { modifier(SavesWhenLeft(save: save)) }
}

private struct SavesWhenLeft: ViewModifier {
    let save: () -> Void
    @FocusState private var isFocused: Bool

    func body(content: Content) -> some View {
        content
            .focused($isFocused)
            .onSubmit(save)
            .onChange(of: isFocused) { if !isFocused { save() } }
    }
}

/// Five stars, like in the Finder and in Apple Photos: the same star again removes them.
struct StarRating: View {
    let stars: Int
    let text: AppText
    let rate: (Int) -> Void

    var body: some View {
        HStack(spacing: 3) {
            ForEach(1...PhotoDescription.mostStars, id: \.self) { star in
                Button { rate(star == stars ? 0 : star) } label: {
                    Image(symbol: star <= stars ? .starFill : .star)
                        .foregroundStyle(star <= stars ? AnyShapeStyle(.tint) : AnyShapeStyle(.secondary))
                }
                .buttonStyle(.borderless)
                .help(text.starCount(star))
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(text.rating)
        .accessibilityValue(text.starCount(stars))
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: rate(min(stars + 1, PhotoDescription.mostStars))
            case .decrement: rate(max(stars - 1, 0))
            @unknown default: break
            }
        }
    }
}

/// When a person was born and, if it is known, when this person died.
struct LifeYearsRow: View {
    let person: PersonLife
    var births: [BirthProposals.Choice] = []
    let text: AppText
    let save: (_ command: String, _ name: String, _ year: Int?) -> Void

    private static let oldestBirth = 1800

    var body: some View {
        let thisYear = Calendar(identifier: .gregorian).component(.year, from: .now)
        let proposed = person.birthYear == nil ? births : []
        VStack(alignment: .leading, spacing: 4) {
            Text(person.name)
            HStack(alignment: .top) {
                YearField(
                    known: person.birthYear, years: Self.oldestBirth...max(person.deathYear ?? thisYear, Self.oldestBirth),
                    prompt: text.birth, label: text.birthYear(of: person.name), refusal: text.writeYear
                ) { save("setBirthYear", person.name, $0) }
                YearField(
                    known: person.deathYear, years: min(person.birthYear ?? Self.oldestBirth, thisYear)...thisYear,
                    prompt: text.death, label: text.deathYear(of: person.name), refusal: text.writeYear
                ) { save("setDeathYear", person.name, $0) }
            }
            if let contact = person.birthContact {
                Text(text.yearFromContact(contact)).textStyle(.callout).foregroundStyle(.secondary)
            }
            ForEach(proposed, id: \.year) { birth in
                Text(text.fromContact(birth.contact)).textStyle(.callout).foregroundStyle(.secondary)
                Button(text.confirmYear(birth.year)) { save("setBirthYear", person.name, birth.year) }
                    .controlSize(.small)
            }
        }
    }
}

/// A year, saved when the person leaves the field. An impossible one is refused.
private struct YearField: View {
    let known: Int?
    let years: ClosedRange<Int>
    let prompt: String
    let label: String
    let refusal: (ClosedRange<Int>) -> String
    let save: (Int?) -> Void
    @State private var typed: String?
    @State private var isRefused = false
    @FocusState private var isFocused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            field
            // The text stays, with what Verso expects.
            if isRefused {
                Text(refusal(years)).textStyle(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var field: some View {
        TextField(label, text: Binding { typed ?? before } set: { (typed, isRefused) = ($0, false) }, prompt: Text(prompt))
            .labelsHidden()
            .textFieldStyle(.roundedBorder)
            .monospacedDigit()
            .focused($isFocused)
            .help(label)
            .onSubmit(commit)
            .onChange(of: isFocused) { if !isFocused { commit() } }
            .onChange(of: known) { (typed, isRefused) = (nil, false) }
    }

    private var before: String { known.map(String.init) ?? "" }

    private func commit() {
        guard let year = typed?.trimmingCharacters(in: .whitespaces) else { return }
        let number = year.count == 4 ? Int(year).flatMap { years.contains($0) ? $0 : nil } : nil
        isRefused = !year.isEmpty && year != before && number == nil
        guard !isRefused else { return }
        typed = nil
        if year != before { save(number) }
    }
}

/// Names of the list under a field.
struct NameChoices: View {
    let names: NameSearch
    let text: AppText
    let choose: (String) -> Void
    let create: (String) -> Void

    var body: some View {
        ForEach(names.found) { found in
            Button { choose(found.name) } label: {
                HStack {
                    Label(found.name, symbol: .personCropCircle)
                    Spacer(minLength: 4)
                    if found.isContact { Text(text.inContacts).textStyle(.callout).foregroundStyle(.secondary) }
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
        }
        if let name = names.newContact {
            Button { create(name) } label: {
                Label(text.createContact(name), symbol: .personCropCircleBadgePlus)
                    .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .foregroundStyle(.tint)
        }
    }
}
