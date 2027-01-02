import SwiftUI
import VersoMetadata

/// When the photos were taken: what is known, any way to write it, and what Verso finds.
struct DateSection: View {
    @Bindable var inspector: PhotoInspector
    let text: AppText
    let quickLook: (String) -> Void

    var body: some View {
        Section(title: text.date) {
            if let problem = inspector.suggestions.dateProblem {
                VStack(alignment: .leading, spacing: 6) {
                    Label(text.problem(problem), symbol: .exclamationmarkTriangleFill)
                        .fixedSize(horizontal: false, vertical: true)
                    if let person = problem.person {
                        LifeYearsRow(person: person, text: text, save: inspector.saveYear)
                    }
                    if let key = inspector.suggestions.dateProblemKey {
                        Button(text.dateIsRight) { inspector.refuse(key) }.controlSize(.small)
                    }
                }
            }
            DateField(
                typed: $inspector.typedDate, answer: inspector.readDate,
                prompt: inspector.date.prompt(text.datePrompt, text), text: text, save: inspector.save
            )
            suggestions
        }
    }

    @ViewBuilder private var suggestions: some View {
        if let date = inspector.proposedDate {
            let refuse = Proposal.Choice(title: text.dismiss) { inspector.refuse(date.dismissKey) }
            if let other = date.otherDateText {
                Proposal(
                    label: text.unclearPrintedDate, note: text.quoted(date.evidence),
                    choices: [
                        .init(title: date.displayLabel) { inspector.use(date: date.dateText) },
                        .init(title: text.day(other)) { inspector.use(date: other) },
                    ],
                    refuse: refuse
                )
            } else {
                Proposal(
                    label: date.source == .printed ? text.printedDate : text.suggestedDate,
                    value: date.displayLabel,
                    note: date.source == .printed ? text.quoted(date.evidence) : text.source(of: date),
                    choices: [.init(title: text.useDate) { inspector.use(date: date.dateText) }],
                    refuse: refuse
                )
            }
        } else if let neighbor = inspector.neighborDate {
            Proposal(label: text.neighborSays, value: neighbor.displayLabel, choices: [
                .init(title: text.useDate) { inspector.use(date: neighbor.dateText) },
            ])
        } else if let estimate = inspector.proposedEstimate {
            EstimateRows(estimate: estimate, inspector: inspector, text: text, quickLook: quickLook)
        }
    }
}

/// Any way to write a date, or a day of the calendar, and what Verso understands.
struct DateField: View {
    @Binding var typed: String
    let answer: DateReader.Answer
    var prompt: String?
    let text: AppText
    var save: () -> Void = {}
    @State private var isChoosingDay = false

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                TextField(text.date, text: $typed, prompt: Text(prompt ?? text.datePrompt))
                    .labelsHidden()
                    .textFieldStyle(.roundedBorder)
                    .saves(save)
                Button { isChoosingDay = true } label: { Image(symbol: .calendar) }
                    .buttonStyle(.borderless)
                    .help(text.chooseDate)
                    .accessibilityLabel(text.chooseDate)
                    .popover(isPresented: $isChoosingDay) {
                        DayChooser(text: text, start: answer.date?.day) { day in
                            typed = day
                            isChoosingDay = false
                            save()
                        }
                    }
            }
            hint
                .textStyle(.callout)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder private var hint: some View {
        switch answer {
        case let .date(date): Text("\(date.displayLabel) · \(text.precision(date.precision))")
        case .unreadable: Label(text.dateUnknown, symbol: .exclamationmarkTriangleFill)
        case let .unclear(readings):
            VStack(alignment: .leading, spacing: 4) {
                Text(text.whichDate)
                HStack {
                    ForEach(readings, id: \.displayLabel) { reading in
                        Button(reading.displayLabel) {
                            typed = reading.displayLabel
                            save()
                        }
                    }
                }
            }
        case .nothing where !typed.isEmpty: EmptyView()
        case .nothing, .reading: Text(text.dateExamples)
        }
    }
}

/// A click on a day is the answer.
struct DayChooser: View {
    let text: AppText
    let choose: (String) -> Void
    @State private var day: Date

    init(text: AppText, start: Date?, choose: @escaping (String) -> Void) {
        self.text = text
        self.choose = choose
        _day = State(initialValue: start ?? .now)
    }

    var body: some View {
        DatePicker(text.date, selection: $day, in: Self.days, displayedComponents: .date)
            .datePickerStyle(.graphical)
            .labelsHidden()
            .environment(\.locale, text.locale)
            .onChange(of: day) { choose(Self.typed(day)) }
            .padding()
    }

    /// The day that the person sees. Without the time zone, it is the one of Greenwich: the day before or
    /// after for many people.
    static func typed(_ day: Date, in zone: TimeZone = .current) -> String {
        day.formatted(Date.ISO8601FormatStyle(timeZone: zone).year().month().day())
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
    let quickLook: (String) -> Void

    private static let mostPeople = 4

    var body: some View {
        if let period = estimate.period {
            Proposal(
                label: text.probably,
                value: period.eventDateISO.map { text.onDay(text.day($0)) } ?? text.years(period.earliestYear, period.latestYear),
                choices: [.init(title: period.eventDateISO == nil ? text.circa(period.bestYear) : text.useDate) {
                    inspector.use(date: period.eventDateISO ?? text.circa(period.bestYear))
                }],
                refuse: .init(title: text.dismiss) { inspector.refuse(estimate.dismissKey) }
            )
        } else {
            Text(text.notEnoughClues).textStyle(.callout).foregroundStyle(.secondary)
        }
        ForEach(estimate.clues) { clue in
            VStack(alignment: .leading, spacing: 6) {
                Text(clue.agrees ? text.clue(clue) : "\(text.pointsElsewhere) \(text.clue(clue))")
                    .textStyle(.callout)
                    .fixedSize(horizontal: false, vertical: true)
                if !clue.proofs.isEmpty {
                    HStack { ForEach(clue.proofs, content: proof) }
                }
            }
        }
        ForEach(estimate.signs, id: \.self) { sign in
            Text(text.sign(sign)).textStyle(.callout).fixedSize(horizontal: false, vertical: true)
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
            .textStyle(.caption1)
        }
        .buttonStyle(.plain)
        .help(text.openProof(proof.year))
        .accessibilityLabel(text.openProof(proof.year))
    }
}
