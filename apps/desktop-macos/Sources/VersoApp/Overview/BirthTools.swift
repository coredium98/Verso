import SwiftUI

/// The birth years of the people of the folder: from the contacts, or written by hand.
struct BirthRows: View {
    let births: FolderTodo.Births
    let overview: FolderOverviewModel
    let text: AppText

    private static let mostNames = 4
    private static let mostFields = 6

    var body: some View {
        Text(text.birthsNote).foregroundStyle(.secondary)
        if !births.people.isEmpty {
            ReviewRow(
                paths: [], title: text.birthsFound(births.people.count), notes: [names], overview: overview,
                quickLook: { _ in },
                answer: .init(title: text.checkBirths) { overview.sheet = .births },
                others: [.init(title: text.dismiss) { overview.forgetBirths(of: births.people.map(\.name)) }]
            )
        }
        if !births.unknown.isEmpty {
            LabeledContent {
                HStack {
                    if births.canAsk { Button(text.look, action: overview.askContacts) }
                    Button(text.importContacts, action: overview.importContacts)
                }
                .disabled(overview.isBusy)
            } label: {
                Text(births.canAsk ? text.askContacts : text.noContactTells).foregroundStyle(.secondary)
            }
            ForEach(births.unknown.prefix(Self.mostFields), id: \.self) { name in
                HStack(alignment: .lastTextBaseline) {
                    LifeYearsRow(person: PersonLife(name: name, birthYear: nil, deathYear: nil), text: text) {
                        overview.saveYear($0, of: $1, $2)
                    }
                    Button(text.iDoNotKnow) { overview.forgetBirths(of: [name]) }
                        .buttonStyle(.borderless)
                        .disabled(overview.isBusy)
                        .accessibilityLabel("\(text.iDoNotKnow), \(name)")
                }
            }
            if births.unknown.count > Self.mostFields {
                Text(text.othersAfter(births.unknown.count - Self.mostFields)).foregroundStyle(.secondary)
            }
        }
    }

    private var names: String {
        let known = births.people.prefix(Self.mostNames).map { person in
            "\(person.name) (\(text.either(person.choices.map { String($0.year) })))"
        }
        return known.joined(separator: ", ") + (births.people.count > Self.mostNames ? "…" : "")
    }
}

/// One line for each person. What is strange or unclear is not chosen.
struct BirthsSheet: View {
    let people: [BirthProposals.Person]
    let overview: FolderOverviewModel
    let text: AppText
    @Environment(\.dismiss) private var dismiss
    @State private var years: [String: Int]

    init(people: [BirthProposals.Person], overview: FolderOverviewModel, text: AppText) {
        self.people = people
        self.overview = overview
        self.text = text
        let sure = people.filter { $0.choices.count == 1 && $0.photoYear == nil }
        _years = State(initialValue: Dictionary(sure.map { ($0.name, $0.choices[0].year) }) { first, _ in first })
    }

    var body: some View {
        CheckSheet(title: text.births, note: text.birthsHint) {
            Section { ForEach(people, id: \.name, content: row) }.disabled(overview.isBusy)
        } buttons: {
            Spacer()
            Button(text.cancel, role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
            Button(text.confirmBirths(years.count)) { overview.confirmBirths(years) }
                .keyboardShortcut(.defaultAction)
                .disabled(overview.isBusy || years.isEmpty)
        }
    }

    @ViewBuilder private func row(_ person: BirthProposals.Person) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            if person.choices.count == 1, let only = person.choices.first {
                Toggle(isOn: Binding { years[person.name] != nil } set: { years[person.name] = $0 ? only.year : nil }) {
                    Text("\(person.name) · \(String(only.year))")
                    Text(text.fromContact(only.contact))
                }
                .toggleStyle(.checkbox)
            } else {
                Text(person.name)
                Text(text.severalContacts).textStyle(.callout).foregroundStyle(.secondary)
                Picker(text.birthYear(of: person.name), selection: Binding { years[person.name] } set: { years[person.name] = $0 }) {
                    ForEach(person.choices, id: \.year) { Text(String($0.year)).tag(Int?.some($0.year)) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .fixedSize()
            }
            if let year = person.photoYear {
                Label(text.olderPhoto(year), symbol: .exclamationmarkTriangleFill).textStyle(.callout)
            }
        }
    }
}
