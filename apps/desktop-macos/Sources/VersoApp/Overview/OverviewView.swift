import Charts
import SwiftUI
import VersoMetadata

/// What the overview asks from its window.
struct OverviewActions {
    let open: (FolderPart) -> Void
    let quickLook: (String) -> Void
    let reveal: (String) -> Void
    let makeBook: () -> Void
    let grantAccess: () -> Void
    let sortInbox: () -> Void
    let merge: ([CopiesToMerge]) async -> Bool
    let backUp: () -> Void
}

/// What a folder holds: who, when, where, and what is still missing.
struct OverviewView: View {
    @Bindable var overview: FolderOverviewModel
    let model: WindowModel
    let actions: OverviewActions

    private var text: AppText { model.text }
    private var browser: PhotoBrowser { overview.browser }

    var body: some View {
        // What is open stays open, whatever happens to the page under it.
        ZStack { content }
            .sheet(item: $overview.sheet, onDismiss: overview.sheetClosed) { sheet in
                switch sheet {
                case let .event(event): EventSheet(event: event, overview: overview, text: text)
                case let .printedDates(folder): PrintedDatesSheet(path: folder, overview: overview, text: text)
                case .map: MapSheet(spots: overview.summary?.map ?? [], text: text, open: actions.open)
                case let .duplicates(groups):
                    MergeSheet(groups: groups, text: text, plan: overview.planMerges, merge: actions.merge)
                case .births:
                    BirthsSheet(people: overview.todo?.births.people ?? [], overview: overview, text: text)
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        if browser.needsPermission || (!browser.isLoading && overview.summary?.photoCount == 0) {
            NoPhotos(browser: browser, model: model, grantAccess: actions.grantAccess)
        } else if let summary = overview.summary {
            page(summary)
        } else {
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func page(_ summary: FolderSummary) -> some View {
        Form {
            TodoSection(overview: overview, text: text, actions: actions)
            FiguresSection(summary: summary, isReading: browser.isReadingDetails, text: text, open: actions.open) {
                Button(text.makeBook, action: actions.makeBook).disabled(!browser.hasLocalPhotos)
            }
            PeopleSection(people: summary.people, overview: overview, text: text, open: actions.open)
            DatesSection(summary: summary, text: text, open: actions.open)
            PlacesSection(places: summary.places, text: text, open: actions.open)
            if !summary.map.isEmpty {
                Section(title: text.map) {
                    PlacesMap(spots: summary.map, text: text, open: actions.open)
                        // Another folder has other places.
                        .id(summary.map.map(\.id))
                        .padding(.vertical, 4)
                    HStack {
                        Text(text.mapNote).textStyle(.callout).foregroundStyle(.secondary)
                        Spacer()
                        Button(text.enlargeMap) { overview.sheet = .map }
                    }
                }
            }
            DuplicatesSection(overview: overview, text: text, actions: actions)
        }
        .formStyle(.grouped)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if model.notice != nil {
                NoticeText(model: model)
                    .textStyle(.callout)
                    .padding(.horizontal, 16)
                    .frame(minHeight: 28)
                    .background(.bar)
                    .overlay(alignment: .top) { Divider() }
            }
        }
    }
}

/// How many photos have a date, a place, people and a story. A click shows those that have none.
private struct FiguresSection<Tool: View>: View {
    let summary: FolderSummary
    let isReading: Bool
    let text: AppText
    let open: (FolderPart) -> Void
    @ViewBuilder let tool: Tool

    var body: some View {
        Section {
            HStack(alignment: .top, spacing: 20) {
                figure(.missingDate, summary.withDate)
                figure(.missingPlace, summary.withPlace)
                figure(.missingPeople, summary.withPeople)
                figure(.missingStory, summary.withStory)
            }
            .padding(.vertical, 4)
        } header: {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    SectionTitle(text.figures)
                    Text(extent).textStyle(.callout).fontWeight(.regular).foregroundStyle(.secondary)
                }
                Spacer()
                tool
            }
        }
    }

    /// "1962 – 1998 · 240 photos"
    private var extent: String {
        let years = summary.years.map(\.year)
        let period = Set([years.min(), years.max()].compactMap { $0 }).sorted().map(String.init).joined(separator: " – ")
        let parts = [period, text.photoCount(summary.photoCount), isReading ? text.readingPhotos : ""]
        return parts.filter { !$0.isEmpty }.joined(separator: " · ")
    }

    private func figure(_ gap: PhotoGap, _ count: Int) -> some View {
        let missing = summary.photoCount - count
        // Rounded down: only a complete folder says 100%.
        let share = Double(count) / Double(max(summary.photoCount, 1))
        let percent = text.percent((share * 100).rounded(.down) / 100)
        return Button { open(.gap(gap)) } label: {
            VStack(alignment: .leading, spacing: 4) {
                Text(text.figure(gap)).foregroundStyle(.secondary)
                Text(percent).textStyle(.title2).fontWeight(.semibold).monospacedDigit()
                ProgressView(value: share).accessibilityHidden(true)
                HStack(spacing: 2) {
                    Text(isReading ? " " : text.missing(missing))
                    if !isReading, missing > 0 { Image(symbol: .chevronRight).imageScale(.small) }
                }
                .textStyle(.callout)
                .foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .allowsHitTesting(!isReading && missing > 0)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(text.figure(gap))
        .accessibilityValue("\(percent), \(text.missing(missing))")
        .accessibilityHint(missing > 0 ? text.gap(gap) : "")
        .accessibilityAddTraits(missing > 0 ? .isButton : [])
    }
}

/// Everyone in the folder. A click shows the photos of that person.
private struct PeopleSection: View {
    let people: [FolderSummary.Person]
    let overview: FolderOverviewModel
    let text: AppText
    let open: (FolderPart) -> Void

    private static let side = 64.0

    var body: some View {
        Section {
            if people.isEmpty {
                Text(text.nobodyYet).foregroundStyle(.secondary)
            } else {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 84), spacing: 12)], spacing: 14) {
                    ForEach(people, content: person)
                }
                .padding(.vertical, 4)
            }
        } header: {
            HStack {
                SectionTitle(text.people)
                Spacer()
                if overview.isFindingFaces {
                    ProgressView().controlSize(.small).accessibilityLabel(text.lookingForFaces)
                }
                Button(text.findFaces, action: overview.findFaces)
                    .disabled(overview.isFindingFaces || !overview.browser.hasLocalPhotos)
            }
        }
    }

    private func person(_ person: FolderSummary.Person) -> some View {
        let portrait = person.portrait
        return Button { open(.person(person.name)) } label: {
            VStack(spacing: 4) {
                PhotoPicture(
                    path: portrait.filePath, modified: overview.modified(portrait.filePath), side: Self.side,
                    face: portrait.faceRegion
                )
                .frame(width: Self.side, height: Self.side)
                .clipShape(.circle)
                Text(person.name).lineLimit(1)
                Text(text.photoCount(person.photoCount)).textStyle(.callout).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .help(person.name)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(person.name), \(text.photoCount(person.photoCount))")
        .accessibilityAddTraits(.isButton)
    }
}

/// How many photos each year or each decade has. A click on a bar shows them.
private struct DatesSection: View {
    let summary: FolderSummary
    let text: AppText
    let open: (FolderPart) -> Void
    @State private var showsDecades: Bool?
    @State private var pointed: Int?

    /// Above this, the bars of the years are too thin to click.
    private static let mostYears = 30

    private var isByDecade: Bool { showsDecades ?? (extent > Self.mostYears) }
    private var extent: Int { (summary.years.map(\.year).max() ?? 0) - (summary.years.map(\.year).min() ?? 0) }
    private var periods: [FolderSummary.Period] { isByDecade ? summary.decades : summary.years }
    /// The length of a bar, in years.
    private var step: Int { isByDecade ? 10 : 1 }

    var body: some View {
        Section {
            if periods.isEmpty {
                Text(text.noDatesYet).foregroundStyle(.secondary)
            } else {
                chart.frame(height: 150).padding(.vertical, 4)
            }
        } header: {
            HStack {
                SectionTitle(text.dates)
                Spacer()
                if summary.decades.count > 1 {
                    Picker(text.dates, selection: Binding { isByDecade } set: { showsDecades = $0 }) {
                        Text(text.byYear).tag(false)
                        Text(text.byDecade).tag(true)
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .fixedSize()
                }
            }
        }
    }

    private func name(_ period: FolderSummary.Period) -> String {
        isByDecade ? text.decade(period.year) : String(period.year)
    }

    private func period(at year: Int) -> FolderSummary.Period? {
        periods.first { $0.year <= year && year < $0.year + step }
    }

    private var range: ClosedRange<Double> {
        let years = periods.map(\.year)
        // A single bar must not fill the whole chart.
        let (first, last) = (years.min() ?? 0, (years.max() ?? 0) + step)
        let margin = Double(max(0, step * 8 - (last - first))) / 2
        return Double(first) - margin...Double(last) + margin
    }

    private func bar(_ period: FolderSummary.Period) -> some ChartContent {
        let isPointed = pointed == period.year
        let start = Double(period.year) + Double(step) * 0.1
        let end = Double(period.year) + Double(step) * 0.9
        let label = isPointed ? "\(name(period)) · \(period.photoCount)" : "\(period.photoCount)"
        return RectangleMark(
            xStart: .value(text.date, start), xEnd: .value(text.date, end),
            yStart: .value(text.photos, 0), yEnd: .value(text.photos, period.photoCount)
        )
        .cornerRadius(3)
        .opacity(pointed == nil || isPointed ? 1 : 0.5)
        .annotation(position: .top, spacing: 2) {
            if isPointed || periods.count <= 12 {
                Text(label).textStyle(.caption1).foregroundStyle(.secondary).fixedSize()
            }
        }
        .accessibilityLabel(name(period))
        .accessibilityValue(text.photoCount(period.photoCount))
    }

    private var chart: some View {
        Chart(periods, content: bar)
        .chartXScale(domain: range)
        .chartXAxis {
            AxisMarks(values: .automatic(desiredCount: 8)) { value in
                if let year = value.as(Double.self), year == year.rounded() {
                    AxisValueLabel { Text(String(Int(year))) }
                }
            }
        }
        .chartYAxis { AxisMarks(values: .automatic(desiredCount: 3)) { AxisGridLine() } }
        .chartOverlay { proxy in
            GeometryReader { geometry in
                Rectangle().fill(.clear).contentShape(.rect)
                    .onContinuousHover { phase in
                        if case let .active(point) = phase {
                            pointed = find(point, proxy, geometry)?.year
                        } else {
                            pointed = nil
                        }
                    }
                    .onTapGesture { point in
                        guard let found = find(point, proxy, geometry) else { return }
                        open(isByDecade ? .decade(found.year) : .year(found.year))
                    }
            }
        }
        // VoiceOver and the keys have the same choice, without the mouse.
        .contextMenu {
            ForEach(periods) { period in
                Button("\(name(period)) (\(period.photoCount))") {
                    open(isByDecade ? .decade(period.year) : .year(period.year))
                }
            }
        }
    }

    private func find(_ point: CGPoint, _ proxy: ChartProxy, _ geometry: GeometryProxy) -> FolderSummary.Period? {
        guard let plot = proxy.plotFrame else { return nil }
        let year: Double? = proxy.value(atX: point.x - geometry[plot].origin.x)
        return year.flatMap { period(at: Int($0.rounded(.down))) }
    }
}

private struct PlacesSection: View {
    let places: [FolderSummary.Place]
    let text: AppText
    let open: (FolderPart) -> Void
    @State private var showsAll = false

    private static let most = 6

    var body: some View {
        Section(title: text.places) {
            if places.isEmpty { Text(text.noPlacesYet).foregroundStyle(.secondary) }
            ForEach(showsAll ? places : Array(places.prefix(Self.most))) { place in
                Button { open(.place(place.place)) } label: {
                    HStack {
                        Label(place.place, symbol: .mappinAndEllipse).lineLimit(1)
                        Spacer(minLength: 8)
                        Text(text.photoCount(place.photoCount)).foregroundStyle(.secondary).monospacedDigit()
                        Image(symbol: .chevronRight).imageScale(.small).foregroundStyle(.secondary)
                            .accessibilityHidden(true)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
            }
            if !showsAll, places.count > Self.most {
                Button(text.showAll(places.count)) { showsAll = true }.buttonStyle(.link)
            }
        }
    }
}

/// Files that show the same picture.
private struct DuplicatesSection: View {
    let overview: FolderOverviewModel
    let text: AppText
    let actions: OverviewActions
    @State private var showsAll = false

    private static let most = 5

    private var groups: [DuplicateGroup] { overview.todo?.duplicateGroups ?? [] }

    var body: some View {
        if !groups.isEmpty {
            Section {
                ForEach(showsAll ? groups : Array(groups.prefix(Self.most))) { group in
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(group.members, content: member)
                        HStack {
                            Button(text.keepAll) { overview.keepAll(group) }.buttonStyle(.borderless)
                            Button(text.mergeCopies) { overview.sheet = .duplicates([group]) }
                        }
                        .disabled(overview.isBusy)
                        .frame(maxWidth: .infinity, alignment: .trailing)
                    }
                }
                if !showsAll, groups.count > Self.most {
                    Button(text.showAll(groups.count)) { showsAll = true }.buttonStyle(.link)
                }
            } header: {
                HStack {
                    SectionTitle(text.duplicates)
                    Spacer()
                    if groups.count > 1 {
                        Button(text.mergeAll(groups.count)) { overview.sheet = .duplicates(groups) }
                    }
                }
            }
        }
    }

    private func member(_ photo: DuplicateGroup.Member) -> some View {
        HStack(spacing: 10) {
            Button { actions.quickLook(photo.filePath) } label: {
                PhotoPicture(path: photo.filePath, modified: photo.modifiedAtUnixMs, side: 44)
                    .frame(width: 44, height: 44)
                    .clipShape(.rect(cornerRadius: 5))
            }
            .buttonStyle(.plain)
            .help(text.openInQuickLook)
            .accessibilityLabel("\(text.openInQuickLook), \(photo.filename)")
            VStack(alignment: .leading, spacing: 2) {
                HStack {
                    Text(photo.filename).lineLimit(1).truncationMode(.middle)
                    if photo.isRecommendedMaster {
                        Label(text.bestOriginal, symbol: .checkmarkCircleFill).textStyle(.callout).foregroundStyle(.secondary)
                    }
                }
                Text(text.details(of: photo)).textStyle(.callout).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer(minLength: 4)
            Button(text.revealInFinder) { actions.reveal(photo.filePath) }.controlSize(.small)
        }
    }
}
