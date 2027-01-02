import SwiftUI
import VersoMetadata

/// What a PDF album holds before the person changes anything.
struct BookPlan {
    let paths: [String]
    let title: String
    let subtitle: String
}

/// Makes a PDF album of some photos.
struct BookSheet: View {
    private enum Style: String, CaseIterable {
        case appleWhite
        case warmLinen
        case museumDark
    }

    private enum Layout: String, CaseIterable {
        case onePerPage
        case twoPerPage
        case mosaicGrid
    }

    let plan: BookPlan
    let text: AppText
    /// True when the file was made: the sheet then closes.
    let create: (SouvenirBookPayloadDTO) async -> Bool
    let close: () -> Void
    @State private var title: String
    @State private var subtitle: String
    @AppStorage("BookLayout") private var layout = Layout.onePerPage
    @AppStorage("BookStyle") private var style = Style.appleWhite
    @AppStorage("BookIsSorted") private var isSorted = true
    @State private var isCreating = false

    init(
        plan: BookPlan, text: AppText, create: @escaping (SouvenirBookPayloadDTO) async -> Bool,
        close: @escaping () -> Void
    ) {
        self.plan = plan
        self.text = text
        self.create = create
        self.close = close
        _title = State(initialValue: plan.title)
        _subtitle = State(initialValue: plan.subtitle)
    }

    var body: some View {
        VStack(spacing: 0) {
            Form {
                Section {
                    TextField(text.bookName, text: $title)
                    TextField(text.bookSubtitle, text: $subtitle)
                } header: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("\(text.bookTitle) · \(text.photoCount(plan.paths.count))")
                        Text(text.bookNote).textStyle(.callout).fontWeight(.regular).foregroundStyle(.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                Section {
                    Picker(text.bookLayout, selection: $layout) {
                        ForEach(Layout.allCases, id: \.self) { Text(title(of: $0)).inMenu() }
                    }
                    Picker(text.bookStyle, selection: $style) {
                        ForEach(Style.allCases, id: \.self) { Text(title(of: $0)).inMenu() }
                    }
                    Toggle(text.bookSorted, isOn: $isSorted)
                }
            }
            .formStyle(.grouped)
            .disabled(isCreating)
            HStack {
                if isCreating {
                    ProgressView().controlSize(.small)
                    Text(text.creatingPDF).foregroundStyle(.secondary)
                }
                Spacer()
                Button(text.cancel, role: .cancel, action: close).keyboardShortcut(.cancelAction).disabled(isCreating)
                Button(text.createPDF, action: start)
                    .keyboardShortcut(.defaultAction)
                    .disabled(isCreating || plan.paths.isEmpty)
            }
            .padding([.horizontal, .bottom])
        }
        .frame(width: 460)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func start() {
        let filled = { (text: String) in text.trimmingCharacters(in: .whitespacesAndNewlines) }
        let book = SouvenirBookPayloadDTO(
            filePaths: plan.paths, title: filled(title).isEmpty ? plan.title : filled(title),
            subtitle: filled(subtitle).isEmpty ? nil : filled(subtitle), layout: layout.rawValue, theme: style.rawValue,
            language: text.languageCode, sortChronologically: isSorted
        )
        isCreating = true
        Task {
            if await create(book) { close() }
            isCreating = false
        }
    }

    private func title(of layout: Layout) -> String {
        switch layout {
        case .onePerPage: text.bookOne
        case .twoPerPage: text.bookTwo
        case .mosaicGrid: text.bookMosaic
        }
    }

    private func title(of style: Style) -> String {
        switch style {
        case .appleWhite: text.bookWhite
        case .warmLinen: text.bookLinen
        case .museumDark: text.bookDark
        }
    }
}
