import SwiftUI
import VersoMetadata

/// A few photos of a proposal. A click opens one in Quick Look.
struct PhotoSamples: View {
    let paths: [String]
    let overview: FolderOverviewModel
    let quickLook: (String) -> Void
    var side = 52.0

    private static let most = 4

    var body: some View {
        HStack(spacing: 4) {
            ForEach(paths.prefix(Self.most), id: \.self) { path in
                Button { quickLook(path) } label: {
                    PhotoPicture(path: path, modified: overview.modified(path), side: side)
                        .frame(width: side, height: side)
                        .clipShape(.rect(cornerRadius: 5))
                }
                .buttonStyle(.plain)
                .help(Self.name(path))
                .accessibilityLabel(Self.name(path))
            }
        }
    }

    static func name(_ path: String) -> String { (path as NSString).lastPathComponent }
}

/// Something to check in a tool of the list: its photos, what it is, and the answers.
struct ReviewRow: View {
    let paths: [String]
    let title: String
    var notes: [String] = []
    let overview: FolderOverviewModel
    let quickLook: (String) -> Void
    let answer: Proposal.Choice
    var others: [Proposal.Choice] = []

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            if !paths.isEmpty { PhotoSamples(paths: paths, overview: overview, quickLook: quickLook) }
            VStack(alignment: .leading, spacing: 6) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).fontWeight(.medium)
                    ForEach(notes.filter { !$0.isEmpty }, id: \.self) {
                        Text($0).textStyle(.callout).foregroundStyle(.secondary)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                HStack {
                    Button(answer.title, action: answer.choose)
                    ForEach(others) { Button($0.title, action: $0.choose).buttonStyle(.borderless) }
                }
                .controlSize(.small)
                .disabled(overview.isBusy)
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(title)
    }
}

/// The photos of a group. The ones without a mark are left out.
struct PhotoPicker: View {
    let paths: [String]
    @Binding var leftOut: Set<String>
    let overview: FolderOverviewModel
    var isEnabled = true

    private static let side = 76.0

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: Self.side), spacing: 8)], alignment: .leading, spacing: 8) {
            ForEach(paths, id: \.self) { path in
                let isChosen = isEnabled && !leftOut.contains(path)
                Button { leftOut.formSymmetricDifference([path]) } label: {
                    PhotoPicture(path: path, modified: overview.modified(path), side: Self.side)
                        .frame(width: Self.side, height: Self.side)
                        .clipShape(.rect(cornerRadius: 6))
                        .opacity(isChosen ? 1 : 0.4)
                        .overlay(alignment: .bottomTrailing) {
                            if isChosen {
                                Image(symbol: .checkmarkCircleFill)
                                    .symbolRenderingMode(.palette)
                                    .foregroundStyle(.white, .tint)
                                    .padding(4)
                            }
                        }
                }
                .buttonStyle(.plain)
                .help(PhotoSamples.name(path))
                .accessibilityLabel(PhotoSamples.name(path))
                .accessibilityAddTraits(isChosen ? .isSelected : [])
            }
        }
        .disabled(!isEnabled || overview.isBusy)
    }
}

/// A window to check something: a title, its explanation, the content, then the buttons.
struct CheckSheet<Content: View, Buttons: View>: View {
    let title: String
    let note: String
    @ViewBuilder let content: Content
    /// After Cancel.
    @ViewBuilder let buttons: Buttons

    var body: some View {
        VStack(spacing: 0) {
            Form {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(title).textStyle(.headline).accessibilityAddTraits(.isHeader)
                        Text(note).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                }
                content
            }
            .formStyle(.grouped)
            Divider()
            HStack { buttons }.padding()
        }
        .frame(width: 560)
        .frame(maxHeight: 680)
        .fixedSize(horizontal: false, vertical: true)
    }
}
