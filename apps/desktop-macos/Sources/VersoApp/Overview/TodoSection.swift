import SwiftUI
import VersoMetadata

/// What a folder asks from the person, in one list. Each row opens its tool.
struct TodoSection: View {
    let overview: FolderOverviewModel
    let text: AppText
    let actions: OverviewActions

    var body: some View {
        Section {
            if let todo = overview.todo, !overview.allRows.isEmpty {
                ForEach(overview.rows) { row in
                    line(row, todo)
                    // Below the title of its row, not below its picture.
                    if row.kind == overview.openID { Group { tool(row.kind, todo) }.padding(.leading, 52) }
                }
                if overview.rows.count < overview.allRows.count {
                    Button(text.showAll(overview.allRows.count), action: overview.showAll).buttonStyle(.link)
                }
            } else if overview.isReading {
                HStack {
                    ProgressView().controlSize(.small)
                    Text(text.lookingAtPhotos).foregroundStyle(.secondary)
                }
            } else {
                Text(text.nothingToDo).foregroundStyle(.secondary)
            }
            ForEach(overview.todo?.answeredPrintedDates ?? [], content: answered)
        } header: {
            Text(text.toDo)
        } footer: {
            if let folders = overview.todo?.unclearFolders, !folders.isEmpty {
                Text(text.unclearFolders(folders)).foregroundStyle(.secondary)
            }
        }
    }

    private func line(_ row: FolderTodo.Row, _ todo: FolderTodo) -> some View {
        let isOpen = row.kind == overview.openID
        let isGap = row.kind == .impossibleDate
        return HStack(spacing: 12) {
            PhotoPicture(
                path: row.picture.filePath, modified: overview.modified(row.picture.filePath), side: 40,
                face: row.picture.faceRegion
            )
            .frame(width: 40, height: 40)
            .clipShape(.rect(cornerRadius: row.kind == .faces ? 20 : 5))
            .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(title(row, todo)).fontWeight(.medium)
                Text(detail(row, todo)).font(.callout).foregroundStyle(.secondary)
            }
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 8)
            Button(isGap ? text.correct : isOpen ? text.hide : text.show) {
                isGap ? actions.open(.gap(.impossibleDate)) : overview.toggle(row.kind)
            }
            .accessibilityLabel("\(isGap ? text.correct : isOpen ? text.hide : text.show), \(title(row, todo))")
        }
    }

    private func title(_ row: FolderTodo.Row, _ todo: FolderTodo) -> String {
        switch row.kind {
        case .impossibleDate: text.gap(.impossibleDate)
        case .printedDates: text.printedDates
        case .keyPhotos: text.keyPhotos(overview.keyPhotos.count)
        case .sameEvents: text.sameEvents
        case .faces: text.whoIsIt
        case .births: text.births
        case .suggestions: text.suggestions
        case .retouches: text.retouches
        }
    }

    private func detail(_ row: FolderTodo.Row, _ todo: FolderTodo) -> String {
        let count = row.photoCount
        return switch row.kind {
        case .impossibleDate: text.impossibleDates(count)
        case .printedDates: text.printedDatesDetail(count, folders: todo.printedDates.count)
        case .keyPhotos: text.keyPhotosDetail(Set(overview.keyPhotos.flatMap(\.event.filePaths)).count)
        case .sameEvents: text.sameEventsDetail(todo.events.count, photos: count)
        case .faces: text.facesDetail(todo.faces.count, photos: count)
        case .births:
            todo.births.people.isEmpty
                ? text.birthsMissing(todo.births.unknown.count) : text.birthsFound(todo.births.people.count)
        case .suggestions: text.suggestionsDetail(count)
        case .retouches: text.retouchesDetail(count)
        }
    }

    @ViewBuilder private func tool(_ kind: FolderTodo.Kind, _ todo: FolderTodo) -> some View {
        switch kind {
        case .impossibleDate: EmptyView()
        case .printedDates:
            PrintedDatesRows(folders: todo.printedDates, overview: overview, text: text, quickLook: actions.quickLook)
        case .keyPhotos:
            if let key = overview.keyPhotos.first {
                KeyPhotoForm(key: key, overview: overview, text: text, quickLook: actions.quickLook).id(key.id)
            }
        case .sameEvents:
            EventRows(events: todo.events, overview: overview, text: text, quickLook: actions.quickLook)
        case .faces:
            FaceGroupRows(faces: overview.faces, editor: overview.editor, text: text, quickLook: actions.quickLook)
            Text(text.facesStayHere).font(.callout).foregroundStyle(.secondary)
        case .births: BirthRows(births: todo.births, overview: overview, text: text)
        case .suggestions: SuggestionRows(todo: todo, overview: overview, text: text, quickLook: actions.quickLook)
        case .retouches: RetouchRows(todo: todo, overview: overview, text: text, quickLook: actions.quickLook)
        }
    }

    /// The person can change an answer about the printed dates of a folder.
    private func answered(_ folder: PrintedDatesFolder) -> some View {
        let name = folder.relativeFolder.isEmpty ? text.thisFolder : folder.relativeFolder
        let answer = folder.trust == .no
            ? text.hiddenDates(name, folder.photoCount) : text.datesAlone(name, folder.photoCount)
        return LabeledContent {
            Button(text.changeAnswer) { overview.trust(folder, nil) }.controlSize(.small).disabled(overview.isBusy)
        } label: {
            Text(answer).foregroundStyle(.secondary)
        }
    }
}
