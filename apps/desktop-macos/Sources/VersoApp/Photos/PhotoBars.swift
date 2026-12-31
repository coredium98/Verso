import SwiftUI

/// What is searched, above the photos: where, which details and which filter.
struct PhotoSearchBar: View {
    let browser: PhotoBrowser
    let model: WindowModel
    let save: () -> Void

    var body: some View {
        let text = model.text
        HStack(spacing: 8) {
            if let source = browser.source, let subfolder = source.relativePath, browser.search.hasWords {
                Text(text.searchIn).foregroundStyle(.secondary)
                Picker(text.searchIn, selection: scope) {
                    Text(subfolder.split(separator: "/").last.map(String.init) ?? subfolder).tag(false)
                    Text(source.name).tag(true)
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .fixedSize()
            }
            ForEach(browser.search.tokens, id: \.self) { token in
                part(token.title(text), symbol: token.kind.symbol) { browser.remove(token) }
            }
            if browser.search.filter != .all {
                part(browser.search.filter.title(text), symbol: "line.3.horizontal.decrease") {
                    browser.filter(by: .all)
                }
            }
            Spacer(minLength: 0)
            if browser.source?.isAlbum == false {
                Button(text.saveSearch, action: save).fixedSize()
            }
        }
        .controlSize(.small)
        .lineLimit(1)
        .padding(.horizontal, 16)
        .padding(.vertical, 7)
        .overlay(alignment: .bottom) { Divider() }
    }

    private var scope: Binding<Bool> {
        Binding { browser.searchesWholeFolder } set: { browser.searchWholeFolder($0) }
    }

    private func part(_ title: String, symbol: String, remove: @escaping () -> Void) -> some View {
        Button(action: remove) {
            HStack(spacing: 4) {
                Image(systemName: symbol)
                Text(title)
                Image(systemName: "xmark").foregroundStyle(.secondary)
            }
        }
        .accessibilityLabel(model.text.removeFromSearch(title))
        .help(model.text.removeFromSearch(title))
    }
}

/// How many photos are shown and chosen, what just happened, and the size of the pictures.
struct PhotoStatusBar: View {
    let browser: PhotoBrowser
    let model: WindowModel

    var body: some View {
        HStack(spacing: 12) {
            Text(count).monospacedDigit().foregroundStyle(.secondary)
            Text(model.notice ?? "")
                .lineLimit(1)
                .truncationMode(.middle)
                .help(model.notice ?? "")
                .frame(maxWidth: .infinity)
            if browser.layout == .grid {
                Slider(value: size, in: PhotoBrowser.tileSizes) {
                    Text(model.text.pictureSize)
                } minimumValueLabel: {
                    Image(systemName: "photo").imageScale(.small)
                } maximumValueLabel: {
                    Image(systemName: "photo").imageScale(.large)
                }
                .labelsHidden()
                .controlSize(.mini)
                .frame(width: 130)
                .help(model.text.pictureSize)
            }
        }
        .font(.callout)
        .padding(.horizontal, 16)
        .frame(height: 28)
        .overlay(alignment: .top) { Divider() }
    }

    private var size: Binding<Double> {
        Binding { browser.tileSize } set: { browser.resizeTiles(to: $0) }
    }

    private var count: String {
        let shown = browser.shownPaths.count
        if !browser.selection.isEmpty { return model.text.selectedCount(browser.selection.count, of: shown) }
        return shown == browser.counts.all
            ? model.text.photoCount(shown)
            : model.text.photoCount(shown, of: browser.counts.all)
    }
}

/// Why no photo is shown, and what to do about it.
struct NoPhotos: View {
    let browser: PhotoBrowser
    let model: WindowModel
    let grantAccess: () -> Void
    @State private var isSlow = false

    var body: some View {
        let text = model.text
        Group {
            if !browser.sections.isEmpty {
                EmptyView()
            } else if browser.isLoading {
                // Most folders open at once.
                ProgressView().opacity(isSlow ? 1 : 0).task {
                    isSlow = false
                    try? await Task.sleep(for: .milliseconds(400))
                    isSlow = true
                }
            } else if browser.needsPermission {
                ContentUnavailableView {
                    Label(text.noAccess, systemImage: "lock")
                } description: {
                    Text(text.noAccessNote)
                } actions: {
                    Button(text.grantAccessAgain, action: grantAccess)
                }
            } else if browser.search.isActive {
                ContentUnavailableView {
                    Label(text.noResult, systemImage: "magnifyingglass")
                } description: {
                    Text(text.noResultNote)
                } actions: {
                    if browser.source?.relativePath != nil, browser.search.hasWords, !browser.searchesWholeFolder {
                        Button(text.searchInFolder(browser.source?.name ?? "")) { browser.searchWholeFolder(true) }
                    }
                    Button(text.showEverything) { browser.clearSearch() }
                }
            } else {
                ContentUnavailableView(
                    text.noPhoto,
                    systemImage: "photo.on.rectangle",
                    description: Text(browser.source?.isAlbum == true ? text.emptyAlbumNote : text.emptyFolderNote)
                )
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

extension SearchToken.Kind {
    var symbol: String {
        switch self {
        case .person: "person"
        case .place: "mappin.and.ellipse"
        case .year, .month: "calendar"
        }
    }
}

extension SearchToken {
    /// A month is kept as its number.
    fileprivate func title(_ text: AppText) -> String {
        guard kind == .month, let number = Int(value), (1...12).contains(number) else { return value }
        var calendar = Calendar(identifier: .gregorian)
        calendar.locale = text.locale
        return calendar.standaloneMonthSymbols[number - 1].capitalized(with: text.locale)
    }
}

extension PhotoFilter {
    func title(_ text: AppText) -> String {
        switch self {
        case .all: text.filterAll
        case .missingDate: text.filterMissingDate
        case .missingPlace: text.filterMissingPlace
        case .incomplete: text.filterIncomplete
        case .favorites: text.filterFavorites
        }
    }
}
