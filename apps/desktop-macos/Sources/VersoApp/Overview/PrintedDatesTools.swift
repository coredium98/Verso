import SwiftUI
import VersoMetadata

/// One question for the printed dates of each folder: can they be trusted?
struct PrintedDatesRows: View {
    let folders: [PrintedDatesFolder]
    let overview: FolderOverviewModel
    let text: AppText
    let quickLook: (String) -> Void

    private static let most = 6

    var body: some View {
        Text(text.printedDatesQuestion).foregroundStyle(.secondary)
        ForEach(folders.prefix(Self.most), content: row)
        if folders.count > Self.most { Text(text.more(folders.count - Self.most)).foregroundStyle(.secondary) }
    }

    @ViewBuilder private func row(_ folder: PrintedDatesFolder) -> some View {
        let doubtful = folder.days.filter { !$0.doubts.isEmpty }
        // A date without a doubt is the best example.
        let days = folder.days.filter(\.doubts.isEmpty) + doubtful
        let paths = days.flatMap(\.filePaths)
        if let example = days.first {
            let dates = text.either(example.datesISO.map(text.day))
            ReviewRow(
                paths: paths,
                title: folder.relativeFolder.isEmpty ? text.thisFolder : folder.relativeFolder,
                notes: [
                    "\(text.photoCount(paths.count)) · \(text.quoted(example.printed.first ?? "")) → \(dates)",
                    doubtful.isEmpty ? "" : text.doubtfulDates(doubtful.count),
                ],
                overview: overview, quickLook: quickLook,
                answer: .init(title: folder.trust == .yes ? text.seeDates : text.trustDates) {
                    overview.sheet = .printedDates(folder.folderPath)
                },
                others: folder.trust == .yes
                    ? [.init(title: text.dismiss) { overview.dismiss(paths.map { "ocr_date:\($0)" }) }]
                    : [
                        .init(title: text.datesOneByOne) { overview.trust(folder, .oneByOne) },
                        .init(title: text.hideDates) { overview.trust(folder, .no) },
                    ]
            )
        }
    }
}

/// The printed dates of a folder, day by day. The strange ones come first and are not chosen.
struct PrintedDatesSheet: View {
    let path: String
    let overview: FolderOverviewModel
    let text: AppText
    @Environment(\.dismiss) private var dismiss
    /// `nil` until the person changes something: the doubtful dates are left out.
    @State private var changed: Set<String>?
    /// The reading that the person chose for an unclear date.
    @State private var readings: [String: String] = [:]
    @State private var last: PrintedDatesFolder?

    /// For the question about the order, once the answer made every date of the folder clear.
    private static let example = (printed: "5 7 94", dates: ["1994-07-05", "1994-05-07"])

    /// It stays on the screen while the list is read again.
    private var folder: PrintedDatesFolder? { overview.printedDates(in: path) ?? last }

    private func leftOut(_ folder: PrintedDatesFolder) -> Set<String> {
        changed ?? Set(folder.days.filter { !$0.doubts.isEmpty }.flatMap(\.filePaths))
    }

    private func date(of day: PrintedDatesFolder.Day) -> String? {
        day.datesISO.count == 1 ? day.datesISO[0] : readings[day.id]
    }

    private func choice(_ folder: PrintedDatesFolder) -> [(date: String, paths: [String])] {
        let left = leftOut(folder)
        return folder.days.compactMap { day in
            let paths = day.filePaths.filter { !left.contains($0) }
            guard let date = date(of: day), !paths.isEmpty else { return nil }
            return (date, paths)
        }
    }

    var body: some View {
        if let folder {
            let choice = choice(folder)
            let count = choice.map(\.paths.count).reduce(0, +)
            CheckSheet(
                title: text.printedDates(of: folder.relativeFolder.isEmpty ? text.thisFolder : folder.relativeFolder),
                note: text.printedDatesHint
            ) {
                if folder.asksOrder { order(folder) }
                ForEach(folder.days) { section($0, in: folder) }
            } buttons: {
                Spacer()
                Button(text.cancel, role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
                Button(text.datePhotos(count)) { overview.date(folder, choice) }
                    .keyboardShortcut(.defaultAction)
                    .disabled(overview.isBusy || count == 0)
            }
            .onAppear { last = folder }
            .onChange(of: folder.order) {
                // The answer changed the days: start from the new ones.
                (last, changed, readings) = (folder, nil, [:])
            }
        }
    }

    private func order(_ folder: PrintedDatesFolder) -> some View {
        let unclear = folder.days.first { $0.datesISO.count > 1 }
        let printed = unclear?.printed.first ?? Self.example.printed
        let dates = unclear?.datesISO ?? Self.example.dates
        return Section {
            Picker(text.orderQuestion(printed), selection: Binding<PrintedDatesFolder.Order?> {
                folder.knownOrder
            } set: { order in
                if let order { overview.trust(folder, folder.trust, order: order) }
            }) {
                Text(text.day(dates[0])).tag(PrintedDatesFolder.Order?.some(.dayFirst))
                Text(text.day(dates[1])).tag(PrintedDatesFolder.Order?.some(.monthFirst))
            }
            .pickerStyle(.radioGroup)
            .disabled(overview.isBusy)
        }
    }

    private func section(_ day: PrintedDatesFolder.Day, in folder: PrintedDatesFolder) -> some View {
        let date = date(of: day)
        let left = leftOut(folder)
        let printed = day.printed.map(text.quoted).joined(separator: ", ")
        let all = Binding {
            date != nil && left.isDisjoint(with: day.filePaths)
        } set: { isChosen in
            changed = isChosen ? left.subtracting(day.filePaths) : left.union(day.filePaths)
        }
        return Section {
            Toggle(isOn: all) {
                Text(date.map(text.day) ?? text.either(day.datesISO.map(text.day)))
                Text("\(printed) · \(text.photoCount(day.filePaths.count))")
            }
            .toggleStyle(.checkbox)
            .disabled(date == nil || overview.isBusy)
            ForEach(day.doubts, id: \.self) { doubt in
                Label(text.doubt(doubt), symbol: .exclamationmarkTriangleFill).textStyle(.callout)
            }
            if day.datesISO.count > 1, !folder.asksOrder {
                Picker(text.date, selection: Binding { date } set: { chosen in
                    readings[day.id] = chosen
                    changed = left.subtracting(day.filePaths)
                }) {
                    ForEach(day.datesISO, id: \.self) { Text(text.day($0)).tag(String?.some($0)) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
            }
            PhotoPicker(
                paths: day.filePaths, leftOut: Binding { left } set: { changed = $0 }, overview: overview,
                isEnabled: date != nil
            )
        }
    }
}
