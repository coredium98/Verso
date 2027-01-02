import Observation
import SwiftUI
import VersoSystem

/// The files at the top of a folder, and where each group of them goes.
@MainActor
@Observable
final class InboxModel {
    struct Group: Decodable, Equatable, Identifiable, Sendable {
        let normalizedKeyword: String
        let displayKeyword: String
        let filenames: [String]
        let suggestedExistingSubfolder: String?
        let suggestedNewFolderName: String
        /// The person leaves these photos here. Nothing asks about them any more.
        let staysHere: Bool?
        var id: String { normalizedKeyword }
    }

    struct Contents: Decodable, Equatable, Sendable {
        let totalFiles: Int
        let groups: [Group]
        let availableSubfolders: [String]
        /// Something that the names repeat, such as the site they come from.
        let suggestedNoisePrefix: String?
        let ignoredRootPrefixes: [String]?
    }

    enum Target: Hashable {
        case existing(String)
        case new
        case stay
    }

    struct Choice: Equatable {
        var target: Target
        var newName: String
        var isRemembered = true
    }

    let ruleID: String
    private(set) var contents: Contents
    var choices: [Group.ID: Choice]
    private(set) var isMoving = false
    private(set) var problem: String?

    @ObservationIgnored private let daemon: DaemonController

    init(ruleID: String, contents: Contents, daemon: DaemonController) {
        self.ruleID = ruleID
        self.contents = contents
        self.daemon = daemon
        choices = Self.firstChoices(contents)
    }

    /// Nothing when no file waits at the top of the folder.
    static func open(_ ruleID: String, daemon: DaemonController) async throws -> InboxModel? {
        let contents: Contents = try await daemon.folders.ask("previewRootInbox", ["ruleID": ruleID])
        return contents.groups.isEmpty ? nil : InboxModel(ruleID: ruleID, contents: contents, daemon: daemon)
    }

    private static func firstChoices(_ contents: Contents) -> [Group.ID: Choice] {
        Dictionary(contents.groups.map { group in
            // The names of a camera say nothing: these photos stay until the person decides.
            let isUnknown = group.suggestedExistingSubfolder == nil && group.suggestedNewFolderName.isEmpty
            let target = group.staysHere == true || isUnknown
                ? .stay : group.suggestedExistingSubfolder.map(Target.existing) ?? .new
            let isRemembered = group.staysHere == true || !isUnknown
            return (group.id, Choice(target: target, newName: group.suggestedNewFolderName, isRemembered: isRemembered))
        }) { first, _ in first }
    }

    private func folder(of group: Group) -> String? {
        guard let choice = choices[group.id] else { return nil }
        let name = switch choice.target {
        case let .existing(name): name
        case .new: choice.newName.trimmingCharacters(in: .whitespacesAndNewlines)
        case .stay: ""
        }
        return name.isEmpty ? nil : name
    }

    var movedCount: Int { contents.groups.filter { folder(of: $0) != nil }.map(\.filenames.count).reduce(0, +) }

    /// True when a group stays here from now on, or no longer does.
    private var changesHabits: Bool {
        contents.groups.contains { group in
            let choice = choices[group.id]
            return choice?.target == .stay && choice?.isRemembered != (group.staysHere ?? false)
        }
    }

    var canMove: Bool { movedCount > 0 || changesHabits }

    /// The names are then grouped without it. The groups that stay keep their choices.
    func ignore(_ prefix: String, _ isIgnored: Bool = true) async {
        let prefix = prefix.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prefix.isEmpty else { return }
        do {
            let command = isIgnored ? "addIgnoredRootPrefix" : "removeIgnoredRootPrefix"
            let answer = try await daemon.change(command, ["ruleID": ruleID, "prefix": prefix])
            contents = try JSONDecoder().decode(Contents.self, from: Data(answer.text.utf8))
            choices = Self.firstChoices(contents).merging(choices) { _, chosen in chosen }
        } catch {
            problem = error.localizedDescription
        }
    }

    /// Returns how many files left, or nothing when it failed.
    func move() async -> Int? {
        struct Decision: Encodable, Sendable {
            let normalizedKeyword: String
            let filenames: [String]
            let mode: String
            let targetSubfolder: String
            let rememberRoute: Bool
        }
        struct Request: Encodable, Sendable {
            let ruleID: String
            let decisions: [Decision]
        }
        let decisions = contents.groups.map { group in
            let (folder, choice) = (folder(of: group), choices[group.id])
            return Decision(
                normalizedKeyword: group.normalizedKeyword, filenames: group.filenames,
                mode: folder == nil ? "skip" : choice?.target == .new ? "createAndMove" : "moveToExisting",
                targetSubfolder: folder ?? "", rememberRoute: (folder != nil || choice?.target == .stay) && choice?.isRemembered == true
            )
        }
        let count = movedCount
        isMoving = true
        defer { isMoving = false }
        do {
            let answer = try await daemon.change("applyRootInboxRouting", Request(ruleID: ruleID, decisions: decisions))
            return WatchedLibrary.read(answer)?.lastError == nil ? count : 0
        } catch {
            problem = error.localizedDescription
            return nil
        }
    }
}

/// Files the photos that were dropped at the top of a folder.
struct InboxSheet: View {
    @Bindable var model: InboxModel
    let folder: String
    let text: AppText
    let done: (Int) -> Void
    let close: () -> Void
    @State private var prefix = ""

    private var typed: String { prefix.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        SheetFrame(
            width: 560, confirm: model.movedCount == 0 && model.canMove ? text.save : text.fileThem(model.movedCount),
            canConfirm: model.canMove || !typed.isEmpty,
            scrolls: true,
            busy: model.isMoving ? text.movingFiles : nil, text: text,
            action: {
                // Return in the field of the ignored words adds them. It must not move the photos.
                guard typed.isEmpty else { return ignore() }
                Task {
                    guard let count = await model.move() else { return }
                    close()
                    if count > 0 { done(count) }
                }
            },
            close: close
        ) {
            Form {
                Section {
                    if let noise = model.contents.suggestedNoisePrefix {
                        LabeledContent(text.repeated(noise)) {
                            Button(text.ignoreIt) { Task { await model.ignore(noise) } }
                        }
                    }
                } header: {
                    SheetTitle(title: text.inboxTitle(folder), note: text.inboxNote)
                }
                ForEach(model.contents.groups) { group in
                    Section { choices(of: group) }
                }
                Section {
                    DisclosureGroup(text.ignoredPrefixes) {
                        HStack {
                            TextField(text.ignoredPrefix, text: $prefix, prompt: Text(text.ignoredPrefixPrompt))
                            Button(text.add, action: ignore).disabled(typed.isEmpty)
                        }
                        ForEach(model.contents.ignoredRootPrefixes ?? [], id: \.self) { ignored in
                            LabeledContent(ignored) {
                                Button(text.stopIgnoring) { Task { await model.ignore(ignored, false) } }
                            }
                        }
                    }
                }
                if let problem = model.problem { SheetProblem(message: problem) }
            }
            .formStyle(.grouped)
            .frame(height: 440)
        }
    }

    private func ignore() {
        let ignored = typed
        prefix = ""
        Task { await model.ignore(ignored) }
    }

    @ViewBuilder
    private func choices(of group: InboxModel.Group) -> some View {
        if let choice = Binding($model.choices[group.id]) {
            VStack(alignment: .leading, spacing: 2) {
                Text(text.inboxGroup(group.displayKeyword, group.filenames.count))
                Text(text.examples(group.filenames)).textStyle(.callout).foregroundStyle(.secondary).lineLimit(1)
            }
            .help(group.filenames.prefix(20).joined(separator: "\n"))
            Picker(text.destination, selection: choice.target) {
                Text(text.newFolder).inMenu().tag(InboxModel.Target.new)
                Text(text.stayHere).inMenu().tag(InboxModel.Target.stay)
                if !model.contents.availableSubfolders.isEmpty {
                    Divider()
                    ForEach(model.contents.availableSubfolders, id: \.self) {
                        Text($0).inMenu().tag(InboxModel.Target.existing($0))
                    }
                }
            }
            if choice.wrappedValue.target == .new { TextField(text.subfolderName, text: choice.newName) }
            Toggle(
                choice.wrappedValue.target == .stay
                    ? text.alwaysLeaveHere(group.displayKeyword) : text.rememberDestination(group.displayKeyword),
                isOn: choice.isRemembered
            )
        }
    }
}
