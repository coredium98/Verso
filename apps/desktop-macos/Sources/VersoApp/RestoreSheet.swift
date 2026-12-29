import SwiftUI

/// Photos of the backup that are not in the watched folders anymore.
struct LostPhotos: Decodable, Equatable {
    struct Moment: Decodable, Equatable, Identifiable {
        let id: String
        /// The backup that noticed it, in local time. Nothing since the latest backup.
        let date: String?
        /// Photos that are perhaps already there, edited. The person compares them.
        let isUncertain: Bool
        let count: Int
        /// The first ones only.
        let files: [String]

        var noticed: Date? {
            let form = Date.ISO8601FormatStyle(timeZone: .current)
                .year().month().day().dateTimeSeparator(.standard).time(includingFractionalSeconds: false)
            return date.flatMap { try? Date($0, strategy: form) }
        }
    }

    /// The latest first.
    let moments: [Moment]
    let earlierFolder: String?
}

/// Lets the person choose what comes back from the backup.
struct RestoreSheet: View {
    let model: SettingsModel
    @Environment(\.dismiss) private var dismiss
    @State private var lost: LostPhotos?
    @State private var chosen: Set<String> = []
    @State private var problem: String?

    private var text: AppText { model.text }

    private var count: Int {
        (lost?.moments ?? []).filter { chosen.contains($0.id) }.map(\.count).reduce(0, +)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(text.restoreTitle).font(.headline)
            Text(text.restoreNote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            found.frame(maxWidth: .infinity, minHeight: 60, maxHeight: 260, alignment: .topLeading)
            HStack {
                Button(text.restoreEverything) {
                    dismiss()
                    Task { await model.restoreEverything() }
                }
                if let folder = lost?.earlierFolder {
                    Button(text.openEarlierVersions) { model.show(folder: folder) }
                }
            }
            Button(text.restoreSettings) {
                dismiss()
                Task { await model.restoreSettings() }
            }
            .help(text.restoreSettingsNote)
            Divider()
            HStack {
                Spacer()
                Button(text.cancel, role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
                Button(text.putBack(count)) {
                    dismiss()
                    Task { await model.restorePhotos(of: chosen) }
                }
                .keyboardShortcut(.defaultAction)
                .disabled(count == 0)
            }
        }
        .padding(20)
        .frame(width: 500)
        .task { await look() }
    }

    @ViewBuilder private var found: some View {
        if let problem {
            Label(problem, systemImage: "exclamationmark.triangle.fill")
        } else if let lost {
            if lost.moments.isEmpty {
                Text(text.restoreNothing)
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 10) {
                        ForEach(lost.moments, content: row)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        } else {
            HStack {
                ProgressView().controlSize(.small)
                Text(text.restoreLooking)
            }
        }
    }

    private func row(_ moment: LostPhotos.Moment) -> some View {
        let title = moment.isUncertain
            ? text.restoreUncertain(moment.count)
            : text.restoreMoment(moment.noticed, count: moment.count)
        let isChosen = Binding { chosen.contains(moment.id) } set: { isOn in
            if isOn { chosen.insert(moment.id) } else { chosen.remove(moment.id) }
        }
        return DisclosureGroup {
            VStack(alignment: .leading) {
                Text(moment.files.joined(separator: "\n")).textSelection(.enabled)
                if moment.count > moment.files.count {
                    Text(text.restoreMore(moment.count - moment.files.count))
                }
            }
            .font(.callout)
            .foregroundStyle(.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
        } label: {
            Toggle(title, isOn: isChosen).toggleStyle(.checkbox)
        }
    }

    private func look() async {
        do {
            let lost = try await model.findLostPhotos()
            chosen = Set(lost.moments.prefix(1).filter { !$0.isUncertain }.map(\.id))
            self.lost = lost
        } catch {
            problem = error.localizedDescription
        }
    }
}
