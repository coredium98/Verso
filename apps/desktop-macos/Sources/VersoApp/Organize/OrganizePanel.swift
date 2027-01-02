import SwiftUI
import VersoSystem

/// The panel beside the subfolders: how the photos are named, or what was renamed lately.
struct OrganizePanel: View {
    @Bindable var organize: OrganizeModel
    let text: AppText
    let actions: OrganizeActions

    var body: some View {
        VStack(spacing: 0) {
            Picker(text.inspector, selection: $organize.part) {
                Text(text.names).inMenu().tag(OrganizeModel.Part.names)
                Text(text.recentActivity).inMenu().tag(OrganizeModel.Part.activity)
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            Divider()
            switch organize.part {
            case .names: names
            case .activity: ActivityList(organize: organize, text: text, actions: actions)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var names: some View {
        Form {
            if let subfolder = organize.subfolder {
                SubfolderSection(subfolder: subfolder, organize: organize, text: text, actions: actions)
            }
            if let folder = organize.folder { FolderSection(settings: folder.settings, organize: organize, text: text) }
        }
        .formStyle(.grouped)
    }
}

/// The name that the next photos get. Verso saves it when the person leaves the field.
struct NameField: View {
    let name: String
    let isAutomatic: Bool
    /// The photos already have it. Otherwise, it is the one of the folder.
    let isFromPhotos: Bool
    let text: AppText
    let save: (String) -> Void
    @State private var typed = ""
    @FocusState private var isFocused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            TextField(text.nameUsed, text: $typed)
                .focused($isFocused)
                .onSubmit(commit)
                .onExitCommand { typed = name }
            if isAutomatic {
                Text(isFromPhotos ? text.nameFromPhotos : text.nameFromFolder)
                    .textStyle(.callout)
                    .foregroundStyle(.secondary)
            } else {
                Button(text.useAutomaticName) { save("") }.buttonStyle(.link).textStyle(.callout)
            }
        }
        .onChange(of: name, initial: true) { typed = name }
        .onChange(of: isFocused) { if !isFocused { commit() } }
        // The panel can describe another folder before the field loses the keys.
        .onDisappear(perform: commit)
    }

    private func commit() {
        let chosen = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        // An empty field means "automatic": the name that Verso finds comes back.
        typed = chosen.isEmpty ? name : chosen
        if chosen != name, !(chosen.isEmpty && isAutomatic) { save(chosen) }
    }
}

/// What the chosen subfolder does in its own way.
private struct SubfolderSection: View {
    let subfolder: NamingRules.Subfolder
    let organize: OrganizeModel
    let text: AppText
    let actions: OrganizeActions

    var body: some View {
        Section(title: subfolder.relativePath) {
            NameField(
                name: subfolder.effectivePrefix, isAutomatic: subfolder.own.customPrefix.isEmpty,
                isFromPhotos: subfolder.isPatternAutoDetected, text: text
            ) { [ruleID = organize.folder?.id] name in
                organize.change(subfolder.id, in: ruleID) { $0.customPrefix = name }
            }
            // Two watched folders can have a subfolder with the same name.
            .id([organize.folder?.id, subfolder.id])
            if subfolder.detectedSeries.count > 1 {
                Picker(text.series, selection: series) {
                    ForEach(subfolder.detectedSeries, id: \.prefix) { series in
                        Text("\(series.prefix) (\(series.fileCount))").inMenu().tag(Optional(series.prefix))
                    }
                }
                Button(text.organizeSeries) { actions.run(.organizeSeries, subfolder.id) }
            } else if !subfolder.earlierPrefixes.isEmpty {
                Text(text.earlierNames(subfolder.earlierPrefixes)).textStyle(.callout).foregroundStyle(.secondary)
            }
            LabeledContent(text.nextName) {
                Text(organize.nextName(in: subfolder) ?? "—").textSelection(.enabled)
            }
            Picker(text.numbers, selection: own(\.counterScopeOverride)) {
                Text(text.sameAsFolder).inMenu().tag(NamingRules.Counter?.none)
                Divider()
                Text(text.title(.perPrefix)).inMenu().tag(Optional(NamingRules.Counter.perPrefix))
                Text(text.title(.perFolder)).inMenu().tag(Optional(NamingRules.Counter.perFolder))
            }
            Toggle(text.numberNewPhotos, isOn: Binding { !subfolder.own.isPaused } set: { isOn in
                organize.change(subfolder.id) { $0.isPaused = !isOn }
            })
            .disabled(!organize.numbersNewPhotos)
            if subfolder.unnumberedFileCount > 0 {
                Button(text.numberFiles(subfolder.unnumberedFileCount)) { actions.run(.numberExisting, subfolder.id) }
            }
            if !subfolder.own.isDefault {
                Button(text.resetSettings) { organize.reset(subfolder.id) }
            }
        }
    }

    /// Nothing is chosen when the name belongs to none of the series.
    private var series: Binding<String?> {
        Binding {
            subfolder.detectedSeries.map(\.prefix).first { $0 == subfolder.effectivePrefix }
        } set: { chosen in
            if let chosen { organize.change(subfolder.id) { $0.customPrefix = chosen } }
        }
    }

    private func own<Value>(_ field: WritableKeyPath<NamingRules.OwnSettings, Value>) -> Binding<Value> {
        Binding { subfolder.own[keyPath: field] } set: { value in
            organize.change(subfolder.id) { $0[keyPath: field] = value }
        }
    }
}

/// What every photo of the watched folder follows.
private struct FolderSection: View {
    let settings: NamingRules.Settings
    let organize: OrganizeModel
    let text: AppText

    private static let separators = ["-", "_", ".", " "]
    private static let mostDigits = 4

    var body: some View {
        Section(title: text.wholeFolder) {
            Toggle(text.numberNewPhotos, isOn: setting(\.isEnabled))
            Picker(text.photosToName, selection: setting(\.targetMode)) {
                Text(text.title(WatchedFolders.TargetMode.subfolders)).inMenu().tag(WatchedFolders.TargetMode.subfolders)
                Text(text.title(WatchedFolders.TargetMode.directFolder)).inMenu().tag(WatchedFolders.TargetMode.directFolder)
            }
            Text(settings.isEnabled ? text.note(settings.targetMode) : text.namesKept).textStyle(.callout).foregroundStyle(.secondary)
            Group {
                Picker(text.numbers, selection: setting(\.counterScope)) {
                    Text(text.title(NamingRules.Counter.perPrefix)).inMenu().tag(NamingRules.Counter.perPrefix)
                    Text(text.title(NamingRules.Counter.perFolder)).inMenu().tag(NamingRules.Counter.perFolder)
                }
                Text(text.note(settings.counterScope)).textStyle(.callout).foregroundStyle(.secondary)
                Picker(text.separator, selection: setting(\.separator)) {
                    // An earlier version may have saved another one.
                    let others = Self.separators.contains(settings.separator) ? [] : [settings.separator]
                    ForEach(Self.separators + others, id: \.self) { Text(text.separatorName($0)).inMenu() }
                }
                Picker(text.digits, selection: setting(\.zeroPadDigits)) {
                    ForEach(1...max(Self.mostDigits, settings.zeroPadDigits), id: \.self) { digits in
                        Text((1...3).map { String(format: "%0\(digits)d", $0) }.joined(separator: ", ")).inMenu()
                    }
                }
                Picker(text.fileKinds, selection: setting(\.mediaFilter)) {
                    ForEach(NamingRules.Files.allCases, id: \.self) { Text(text.title($0)).inMenu() }
                }
                if settings.targetMode == .subfolders {
                    Toggle(text.includeNested, isOn: setting(\.includeNestedSubfolders))
                    Toggle(isOn: setting(\.autoNormalizeSubfolders)) {
                        Text(text.tidyNames)
                        Text(text.tidyNamesNote)
                    }
                }
                Toggle(text.lowercaseExtension, isOn: setting(\.lowercaseExtension))
            }
            .disabled(!settings.isEnabled)
        }
        if !remembered.isEmpty {
            Section(title: text.rememberedFolders) {
                Text(text.rememberedFoldersNote).textStyle(.callout).foregroundStyle(.secondary)
                ForEach(remembered, id: \.key) { word, folder in
                    LabeledContent {
                        Button(text.forgetFolder) { organize.forgetFolder(of: word) }
                            .controlSize(.small)
                            .accessibilityLabel("\(text.forgetFolder), \(text.photosNamed(word))")
                    } label: {
                        Text(text.photosNamed(word))
                        Text(folder.isEmpty ? text.staysAtTop : folder)
                    }
                }
            }
        }
    }

    private var remembered: [(key: String, value: String)] {
        (organize.folder?.rememberedFolders ?? [:]).sorted { $0.key.localizedStandardCompare($1.key) == .orderedAscending }
    }

    private func setting<Value>(_ field: WritableKeyPath<NamingRules.Settings, Value>) -> Binding<Value> {
        Binding { settings[keyPath: field] } set: { value in organize.change { $0[keyPath: field] = value } }
    }
}

/// The latest files that Verso renamed, moved or put in the Trash. Each one can come back.
private struct ActivityList: View {
    @Bindable var organize: OrganizeModel
    let text: AppText
    let actions: OrganizeActions

    private struct Day: Identifiable {
        let id: Date
        var activity: [NamingRules.Activity]
    }

    /// The latest first, as the core gives them.
    private var days: [Day] {
        organize.activity.reduce(into: []) { days, activity in
            let day = Calendar.current.startOfDay(for: activity.date ?? .distantPast)
            if days.last?.id == day { days[days.count - 1].activity.append(activity) } else {
                days.append(Day(id: day, activity: [activity]))
            }
        }
    }

    var body: some View {
        if organize.activity.isEmpty {
            ContentUnavailableView {
                Label(text.noActivity, symbol: .arrowUturnBackward)
            } description: {
                Text(text.noActivityNote)
            }
            .frame(maxHeight: .infinity)
        } else {
            List(selection: $organize.selectedActivity) {
                ForEach(days) { day in
                    Section(title: text.day(day.id)) { ForEach(day.activity, content: row) }
                }
            }
            .contextMenu(forSelectionType: NamingRules.Activity.ID.self) { chosen in
                if let activity = organize.activity.first(where: { chosen.contains($0.id) }) {
                    Button(text.quickLook) { actions.quickLook(activity.destinationPath) }
                    Button(text.revealInFinder) { actions.reveal(activity.destinationPath) }
                    Button(text.copyName) { actions.copy(activity.name) }
                    Divider()
                    Button(text.undo) { organize.undo(activity) }
                }
            } primaryAction: { chosen in
                if let activity = organize.activity.first(where: { chosen.contains($0.id) }) {
                    actions.reveal(activity.destinationPath)
                }
            }
            .onKeyPress(.space) {
                guard let activity = organize.chosenActivity else { return .ignored }
                actions.quickLook(activity.destinationPath)
                return .handled
            }
            Divider()
            HStack {
                Button(text.clearList, action: organize.clearActivity).help(text.clearListNote)
                Spacer()
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        }
    }

    private func row(_ activity: NamingRules.Activity) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(activity.name).lineLimit(1).truncationMode(.middle)
                Text(details(activity)).textStyle(.callout).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle)
            }
            Spacer(minLength: 4)
            Button { organize.undo(activity) } label: { Image(symbol: .arrowUturnBackward) }
                .buttonStyle(.borderless)
                .help(text.undoChange(activity.name))
                .accessibilityLabel(text.undoChange(activity.name))
        }
        .help(activity.destinationPath)
    }

    /// Where the file was, and when it changed.
    private func details(_ activity: NamingRules.Activity) -> String {
        let before = activity.kind == .trash
            ? text.movedToTrash
            : [activity.previousFolder, activity.originalFilename].compactMap { $0 }.joined(separator: " / ")
        return [before, activity.date.map(text.time)].compactMap { $0 }.joined(separator: " · ")
    }
}
