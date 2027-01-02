import SwiftUI

/// What is searched, above the photos: where, which details and which filter.
struct PhotoSearchBar: View {
    let browser: PhotoBrowser
    let model: WindowModel
    let save: () -> Void
    let correctPerson: () -> Void
    let years: (_ person: String) -> PersonYears
    @State private var openYears: PersonYears?

    var body: some View {
        HStack(spacing: 8) {
            if model.openPerson != nil, browser.selection.isEmpty, !browser.search.isActive {
                // Whole, or not at all: half a sentence helps nobody.
                ViewThatFits(in: .horizontal) {
                    Text(model.text.choosePhotosToCorrect).foregroundStyle(.secondary).fixedSize()
                    Color.clear.frame(width: 0, height: 0)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                // Many details scroll, rather than push the buttons out of the window.
                ScrollView(.horizontal) { details }
                    .scrollIndicators(.never)
                    .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
                    .frame(minWidth: 120)
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) { actions }.fixedSize()
                Menu { actions } label: { Image(symbol: .ellipsis) }
                    .fixedSize()
                    .accessibilityLabel(model.text.moreActions)
                    .help(model.text.moreActions)
            }
            .layoutPriority(1)
        }
        .controlSize(.small)
        .lineLimit(1)
        .padding(.horizontal, 16)
        .padding(.vertical, 7)
        .overlay(alignment: .bottom) { Divider() }
        .popover(item: $openYears, attachmentAnchor: .rect(.bounds), arrowEdge: .bottom) { years in
            PersonYearsView(years: years, text: model.text).readable()
        }
    }

    private var details: some View {
        let text = model.text
        return HStack(spacing: 8) {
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
                part(browser.search.filter.title(text), symbol: .lineHorizontalDecrease) {
                    browser.filter(by: .all)
                }
            }
        }
    }

    @ViewBuilder private var actions: some View {
        if let person = model.openPerson {
            let title = browser.selection.isEmpty ? model.text.changeNameEverywhere : model.text.isNot(person)
            Button(title, action: correctPerson).disabled(browser.shownPaths.isEmpty)
            if browser.selection.isEmpty {
                Button(model.text.birthAndContact) { openYears = years(person) }
            }
        }
        if browser.isOtherSearch {
            Button(model.text.restoreSearch, action: browser.restoreSearch)
            Button(model.text.updateAlbum) { Task { await browser.updateAlbum() } }
                .disabled(!browser.search.isActive)
        }
        if browser.source?.isAlbum == false, !browser.sections.isEmpty {
            Button(model.text.saveSearch, action: save)
        }
    }

    private var scope: Binding<Bool> {
        Binding { browser.searchesWholeFolder } set: { browser.searchWholeFolder($0) }
    }

    private func part(_ title: String, symbol: Symbol, remove: @escaping () -> Void) -> some View {
        Button(action: remove) {
            HStack(spacing: 4) {
                Image(symbol: symbol)
                Text(title)
                Image(symbol: .xmark).foregroundStyle(.secondary)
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
    let large: LargePhotoState

    var body: some View {
        // In a narrow window, what just happened takes the place of the slider for a few seconds.
        ViewThatFits(in: .horizontal) {
            row(hasSlider: true)
            row(hasSlider: model.notice == nil)
        }
        .textStyle(.callout)
        .padding(.horizontal, 16)
        .frame(minHeight: 28)
        .overlay(alignment: .top) { Divider() }
    }

    private func row(hasSlider: Bool) -> some View {
        HStack(spacing: 12) {
            Text(count).monospacedDigit().foregroundStyle(.secondary).fixedSize()
            NoticeText(model: model)
            if browser.isLarge {
                let action = large.isPlaying ? model.text.stopSlideshow : model.text.playSlideshow
                Button(action, symbol: large.isPlaying ? .pauseFill : .playFill) { large.play(!large.isPlaying) }
                    .labelStyle(.iconOnly)
                    .buttonStyle(.borderless)
                    .disabled(!large.canPlay)
                    .help(action)
                if hasSlider {
                    sizeSlider(zoom, in: 0...max(1, log2(large.largestZoom)), model.text.photoZoom)
                        .disabled(large.isPlaying)
                }
            } else if browser.layout == .grid, hasSlider {
                sizeSlider(size, in: PhotoBrowser.tileSizes, model.text.pictureSize)
            }
        }
    }

    private func sizeSlider(_ value: Binding<Double>, in range: ClosedRange<Double>, _ title: String) -> some View {
        Slider(value: value, in: range) {
            Text(title)
        } minimumValueLabel: {
            Image(symbol: .photo).imageScale(.small)
        } maximumValueLabel: {
            Image(symbol: .photo).imageScale(.large)
        }
        .labelsHidden()
        .controlSize(.mini)
        .frame(width: 130)
        .help(title)
    }

    /// Each step of the slider enlarges as much as the one before.
    private var zoom: Binding<Double> {
        Binding { log2(max(1, large.zoom)) } set: { large.zoomTo(exp2($0)) }
    }

    private var size: Binding<Double> {
        Binding { browser.tileSize } set: { browser.resizeTiles(to: $0) }
    }

    private var count: String {
        let shown = browser.shownPaths.count
        if let photo = browser.largePhoto, let position = browser.shownPaths.firstIndex(of: photo.filePath) {
            return model.text.position(position + 1, of: shown)
        }
        if !browser.selection.isEmpty { return model.text.selectedCount(browser.selection.count, of: shown) }
        return shown == browser.counts.all
            ? model.text.photoCount(shown)
            : model.text.photoCount(shown, of: browser.counts.all)
    }
}

/// What was just done, with the way back.
struct NoticeText: View {
    let model: WindowModel

    var body: some View {
        HStack(spacing: 8) {
            Text(model.notice ?? "")
                .lineLimit(1)
                .truncationMode(.middle)
                .help(model.notice ?? "")
            if model.notice != nil, let action = model.noticeAction {
                Button(action.title, action: action.run).controlSize(.small).fixedSize()
            }
        }
        .frame(maxWidth: .infinity)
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
                    Label(text.noAccess, symbol: .lock)
                } description: {
                    Text(text.noAccessNote)
                } actions: {
                    Button(text.grantAccessAgain, action: grantAccess)
                }
            } else if browser.search.isActive {
                ContentUnavailableView {
                    Label(text.noResult, symbol: .magnifyingglass)
                } description: {
                    Text(text.noResultNote)
                } actions: {
                    if browser.source?.relativePath != nil, browser.search.hasWords, !browser.searchesWholeFolder {
                        Button(text.searchInFolder(browser.source?.name ?? "")) { browser.searchWholeFolder(true) }
                    }
                    Button(text.showEverything) { browser.clearSearch() }
                }
            } else {
                ContentUnavailableView {
                    Label(text.noPhoto, symbol: .photoOnRectangle)
                } description: {
                    Text(browser.source?.isAlbum == true ? text.emptyAlbumNote : text.emptyFolderNote)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

extension SearchToken.Kind {
    var symbol: Symbol {
        switch self {
        case .person: .person
        case .place: .mappinAndEllipse
        case .year, .month: .calendar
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
