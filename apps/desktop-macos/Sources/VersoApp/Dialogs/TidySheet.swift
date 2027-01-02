import SwiftUI

/// Shows what would change in the names of a folder, and does what the person keeps of it.
struct TidySheet: View {
    let tidy: FolderTidy
    let folder: String
    let text: AppText
    /// False when it did not work.
    let run: (FolderTidy.Choice) async -> Bool
    let close: () -> Void
    @State private var choice: FolderTidy.Choice
    @State private var isRunning = false

    init(
        tidy: FolderTidy, folder: String, text: AppText, run: @escaping (FolderTidy.Choice) async -> Bool,
        close: @escaping () -> Void
    ) {
        self.tidy = tidy
        self.folder = folder
        self.text = text
        self.run = run
        self.close = close
        _choice = State(initialValue: tidy.everything)
    }

    /// Only one thing to do: its title says it, and nothing is left to choose.
    private var isAlone: Bool { [tidy.spaces != nil, tidy.capitals != nil, tidy.numbers != nil].filter { $0 }.count == 1 }

    var body: some View {
        SheetFrame(
            width: 520, confirm: confirm, canConfirm: !choice.isEmpty,
            busy: isRunning ? text.renamingFiles : nil, text: text,
            action: {
                isRunning = true
                Task {
                    // After a failure, the choices stay on the screen.
                    if await run(choice) { close() } else { isRunning = false }
                }
            },
            close: close
        ) {
            Form {
                Section {
                    if let spaces = tidy.spaces { self.spaces(spaces) }
                } header: {
                    SheetTitle(title: title, note: text.tidyNote)
                }
                if let capitals = tidy.capitals { Section { self.capitals(capitals) } }
                if let numbers = tidy.numbers { Section { self.numbers(numbers) } }
            }
            .formStyle(.grouped)
        }
    }

    private var title: String {
        guard isAlone else { return text.tidyFolder(folder) }
        if tidy.spaces != nil { return text.cleanSpaces(in: folder) }
        return tidy.capitals != nil ? text.capitalizeFolders(in: folder) : text.numberPhotos(in: folder)
    }

    private var confirm: String {
        guard isAlone else { return text.tidy }
        if tidy.spaces != nil { return text.clean }
        return tidy.capitals != nil ? text.capitalize : text.numberThem
    }

    @ViewBuilder
    private func spaces(_ spaces: FolderTidy.Spaces) -> some View {
        ForEach(spaces.categories) { category in
            VStack(alignment: .leading, spacing: 6) {
                Toggle(text.spaces(category.kind, category.fileCount), isOn: isCleaned(category.kind))
                NameChanges(
                    changes: [.init(
                        before: category.sample.originalFilename.showingStraySpaces,
                        after: category.sample.cleanedFilename
                    )],
                    text: text
                )
            }
        }
    }

    private func isCleaned(_ kind: FolderTidy.Spaces.Kind) -> Binding<Bool> {
        Binding { choice.spaces.contains(kind) } set: { isOn in
            if isOn { choice.spaces.insert(kind) } else { choice.spaces.remove(kind) }
        }
    }

    @ViewBuilder
    private func capitals(_ capitals: FolderTidy.Capitals) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            line(capitals.totalFolders > 0 ? text.capitalizedFolders(capitals.totalFolders) : text.capitalizedFiles(capitals.totalFiles), isOn: $choice.capitalizes)
            NameChanges(
                changes: (capitals.folderSamples.isEmpty ? capitals.fileSamples : capitals.folderSamples)
                    .prefix(3).map { .init(before: $0.original, after: $0.capitalized) },
                text: text
            )
        }
        if capitals.totalFolders > 0, capitals.totalFiles > 0 {
            Toggle(text.alsoTheirFiles(capitals.totalFiles), isOn: $choice.renamesFiles).disabled(!choice.capitalizes)
        }
    }

    private func numbers(_ numbers: FolderTidy.Numbers) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            line(text.numberedFiles(numbers.totalFiles, folders: numbers.affectedDirectories), isOn: $choice.numbers)
            // The lines above change the names first: these examples would not be exact.
            if choice.spaces.isEmpty, !choice.capitalizes {
                NameChanges(
                    changes: numbers.samples.prefix(3).map { .init(before: $0.originalFilename, after: $0.newFilename) },
                    text: text
                )
            }
        }
    }

    @ViewBuilder
    private func line(_ title: String, isOn: Binding<Bool>) -> some View {
        if isAlone { Text(title) } else { Toggle(title, isOn: isOn) }
    }
}

extension String {
    /// The spaces that Verso removes from a file name, as dots.
    var showingStraySpaces: String {
        let (stem, fileExtension) = lastIndex(of: ".").map { (self[..<$0], self[$0...]) } ?? (self[...], "")
        let words = stem.drop { $0.isWhitespace }
        let start = String(repeating: "·", count: stem.count - words.count)
        let trimmed = words.reversed().drop { $0.isWhitespace }.reversed()
        let end = String(repeating: "·", count: words.count - trimmed.count)
        var middle = ""
        var isAfterSpace = false
        for letter in trimmed {
            middle.append(letter.isWhitespace && isAfterSpace ? "·" : letter)
            isAfterSpace = letter.isWhitespace
        }
        return start + middle + end + fileExtension
    }
}
