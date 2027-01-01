import SwiftUI
import VersoMetadata

/// When the photos were taken: what is known, any way to write it, and what Verso finds.
struct DateSection: View {
    @Bindable var inspector: PhotoInspector
    let text: AppText
    let quickLook: (String) -> Void
    @State private var isChoosingDay = false

    var body: some View {
        Section(text.date) {
            CurrentValue(value: inspector.date, text: text)
            if let problem = inspector.suggestions.dateProblem {
                VStack(alignment: .leading, spacing: 6) {
                    Label(text.problem(problem), symbol: .exclamationmarkTriangleFill)
                        .fixedSize(horizontal: false, vertical: true)
                    if let person = problem.person {
                        LifeYearsRow(person: person, text: text, save: inspector.saveYear)
                    }
                }
            }
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    TextField(text.date, text: $inspector.typedDate, prompt: Text(text.datePrompt))
                        .labelsHidden()
                        .textFieldStyle(.roundedBorder)
                    Button { isChoosingDay = true } label: { Image(symbol: .calendar) }
                        .buttonStyle(.borderless)
                        .help(text.chooseDate)
                        .accessibilityLabel(text.chooseDate)
                        .popover(isPresented: $isChoosingDay) {
                            DayChooser(text: text) { day in
                                inspector.typedDate = day
                                isChoosingDay = false
                            }
                        }
                }
                hint
                    .font(.callout)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            suggestions
        }
    }

    @ViewBuilder private var hint: some View {
        switch inspector.readDate {
        case let .date(date): Text("\(date.displayLabel) · \(text.precision(date.precision))")
        case .unreadable: Label(text.dateUnknown, symbol: .exclamationmarkTriangleFill)
        case .nothing, .reading: Text(text.dateExamples)
        }
    }

    @ViewBuilder private var suggestions: some View {
        if let date = inspector.proposedDate {
            let refuse = Proposal.Choice(title: text.dismiss) { inspector.refuse(date.dismissKey) }
            if let other = date.otherDateText {
                Proposal(
                    label: text.unclearPrintedDate, note: text.quoted(date.evidence),
                    choices: [
                        .init(title: date.displayLabel) { inspector.typedDate = date.dateText },
                        .init(title: day(other)) { inspector.typedDate = other },
                    ],
                    refuse: refuse
                )
            } else {
                Proposal(
                    label: date.source == .printed ? text.printedDate : text.suggestedDate,
                    value: date.displayLabel,
                    note: date.source == .printed ? text.quoted(date.evidence) : text.source(of: date),
                    choices: [.init(title: text.use) { inspector.typedDate = date.dateText }],
                    refuse: refuse
                )
            }
        } else if let neighbor = inspector.neighborDate {
            Proposal(label: text.neighborSays, value: neighbor.displayLabel, choices: [
                .init(title: text.use) { inspector.typedDate = neighbor.dateText },
            ])
        } else if let estimate = inspector.proposedEstimate {
            EstimateRows(estimate: estimate, inspector: inspector, text: text, day: day, quickLook: quickLook)
        }
    }

    /// A day as the photos show it.
    private func day(_ iso: String) -> String {
        var photo = MediaMetadataSummary(filePath: "", filename: "", mediaKind: .photo, fileSizeBytes: 0)
        photo.captureDateRaw = iso
        return PhotoDescription(photo: photo, text: text).date ?? iso
    }
}

private struct DayChooser: View {
    let text: AppText
    let choose: (String) -> Void
    @State private var day = Date.now

    var body: some View {
        VStack(alignment: .trailing) {
            DatePicker(text.date, selection: $day, in: Self.days, displayedComponents: .date)
                .datePickerStyle(.graphical)
                .labelsHidden()
                .environment(\.locale, text.locale)
            Button(text.use) { choose(day.formatted(.iso8601.year().month().day().dateSeparator(.dash))) }
                .keyboardShortcut(.defaultAction)
        }
        .padding()
    }

    private static let days: ClosedRange<Date> = {
        let calendar = Calendar(identifier: .gregorian)
        let first = calendar.date(from: DateComponents(year: 1850, month: 1, day: 1)) ?? .distantPast
        let last = calendar.date(from: DateComponents(year: 2099, month: 12, day: 31)) ?? .distantFuture
        return first...last
    }()
}

/// The probable years of a photo, and the photos that say so. The person decides.
private struct EstimateRows: View {
    let estimate: DateEstimate
    let inspector: PhotoInspector
    let text: AppText
    let day: (String) -> String
    let quickLook: (String) -> Void

    private static let mostPeople = 4

    var body: some View {
        if let period = estimate.period {
            Proposal(
                label: text.probably,
                value: period.eventDateISO.map { text.onDay(day($0)) } ?? text.years(period.earliestYear, period.latestYear),
                choices: [.init(title: period.eventDateISO == nil ? text.circa(period.bestYear) : text.use) {
                    inspector.typedDate = period.eventDateISO ?? text.circa(period.bestYear)
                }],
                refuse: .init(title: text.dismiss) { inspector.refuse(estimate.dismissKey) }
            )
        } else {
            Text(text.notEnoughClues).font(.callout).foregroundStyle(.secondary)
        }
        ForEach(estimate.clues) { clue in
            VStack(alignment: .leading, spacing: 6) {
                Text(clue.agrees ? text.clue(clue) : "\(text.pointsElsewhere) \(text.clue(clue))")
                    .font(.callout)
                    .fixedSize(horizontal: false, vertical: true)
                if !clue.proofs.isEmpty {
                    HStack { ForEach(clue.proofs, content: proof) }
                }
            }
        }
        ForEach(estimate.signs, id: \.self) { sign in
            Text(text.sign(sign)).font(.callout).fixedSize(horizontal: false, vertical: true)
        }
        if !estimate.people.isEmpty {
            DisclosureGroup(text.lifeYears) {
                ForEach(estimate.people.prefix(Self.mostPeople)) { person in
                    let births = inspector.births.first { $0.name == person.name }?.choices ?? []
                    LifeYearsRow(person: person, births: births, text: text, save: inspector.saveYear)
                }
            }
        }
    }

    private func proof(_ proof: DateEstimate.Proof) -> some View {
        Button { quickLook(proof.filePath) } label: {
            VStack(spacing: 2) {
                PhotoPicture(path: proof.filePath, modified: proof.modifiedAtUnixMs, side: 44)
                    .frame(width: 44, height: 44)
                    .clipShape(.rect(cornerRadius: 4))
                Text(String(proof.year)).monospacedDigit()
                if proof.isPrinted { Text(text.printed).foregroundStyle(.secondary) }
            }
            .font(.caption)
        }
        .buttonStyle(.plain)
        .help(text.openProof(proof.year))
        .accessibilityLabel(text.openProof(proof.year))
    }
}
