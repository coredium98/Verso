import AppKit
import os
import SwiftUI

/// What the help shows.
@MainActor
@Observable
final class HelpModel {
    var text: AppText
    var search = ""
    var chosen: HelpTopic.ID? = .start

    init(text: AppText) { self.text = text }

    var topics: [HelpTopic] { search.isEmpty ? HelpTopic.all(text) : HelpTopic.matching(search, text) }
}

/// The help, in its own window: it stays open beside what the person does.
@MainActor
final class HelpWindowController: NSObject, NSWindowDelegate, NSUserInterfaceItemSearching {
    private let daemon: DaemonController
    let model: HelpModel
    private(set) var window: NSWindow?
    private nonisolated let searchedText: OSAllocatedUnfairLock<AppText>

    init(daemon: DaemonController) {
        self.daemon = daemon
        let text = AppText(language: daemon.language)
        model = HelpModel(text: text)
        searchedText = OSAllocatedUnfairLock(initialState: text)
        super.init()
        daemon.stateChanges.add { [weak self] in self?.followLanguage() }
    }

    func show(_ topic: HelpTopic.ID? = nil) {
        NSApp.setActivationPolicy(.regular)
        if window == nil { makeWindow() }
        if let topic {
            model.search = ""
            model.chosen = topic
        }
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    /// Creates the window without showing it yet.
    func makeWindow() {
        let window = NSWindow(contentViewController: NSHostingController(rootView: HelpView(model: model)))
        window.identifier = .help
        window.styleMask = [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView]
        window.collectionBehavior = .fullScreenNone
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.setContentSize(NSSize(width: 760, height: 520))
        window.contentMinSize = NSSize(width: 600, height: 380)
        window.center()
        window.setFrameAutosaveName("VersoHelpFrame")
        self.window = window
        followLanguage()
    }

    func windowWillClose(_ notification: Notification) {
        window = nil
        daemon.hideFromDockWhenIdle()
    }

    private func followLanguage() {
        let text = AppText(language: daemon.language)
        model.text = text
        searchedText.withLock { $0 = text }
        window?.title = model.text.versoHelp
    }

    // MARK: - Search field of the Help menu

    // macOS can ask from any thread.

    nonisolated func searchForItems(
        withSearch searchString: String, resultLimit: Int, matchedItemHandler: @escaping ([Any]) -> Void
    ) {
        let found = HelpTopic.matching(searchString, searchedText.withLock(\.self)).prefix(resultLimit)
        matchedItemHandler(found.map(\.id.rawValue))
    }

    nonisolated func localizedTitles(forItem item: Any) -> [String] {
        guard let id = (item as? String).flatMap(HelpTopic.ID.init) else { return [] }
        return [searchedText.withLock(\.self).helpTopic(id).title]
    }

    nonisolated func performAction(forItem item: Any) {
        guard let id = (item as? String).flatMap(HelpTopic.ID.init) else { return }
        Task { @MainActor in show(id) }
    }
}

private struct HelpView: View {
    @Bindable var model: HelpModel

    private var text: AppText { model.text }

    var body: some View {
        NavigationSplitView {
            List(model.topics, selection: $model.chosen) { topic in
                Label(topic.title, symbol: topic.symbol)
            }
            .navigationSplitViewColumnWidth(min: 210, ideal: 250, max: 320)
            .searchable(text: $model.search, placement: .sidebar, prompt: text.searchHelp)
            .overlay {
                if model.topics.isEmpty { Text(text.noHelpFound).foregroundStyle(.secondary) }
            }
        } detail: {
            if let chosen = model.chosen { page(text.helpTopic(chosen)) }
        }
        .onChange(of: model.search) {
            if !model.topics.contains(where: { $0.id == model.chosen }) { model.chosen = model.topics.first?.id }
        }
    }

    private func page(_ topic: HelpTopic) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(topic.title).font(.title).fontWeight(.semibold).accessibilityAddTraits(.isHeader)
                Text(topic.intro).font(.title3).foregroundStyle(.secondary)
                ForEach(topic.steps, id: \.self) { step in
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Text(verbatim: "•").foregroundStyle(.secondary).accessibilityHidden(true)
                        Text(step)
                    }
                }
            }
            .textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: 560, alignment: .leading)
            .padding(28)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}
