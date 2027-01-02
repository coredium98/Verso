import AppKit
import SwiftUI

/// The small window of the updates. It shows even when another sheet is open, or when the main window is closed.
@MainActor
final class UpdateWindowController: NSObject, NSWindowDelegate {
    private let daemon: DaemonController
    private let windowModel: WindowModel
    let model: UpdateModel
    private(set) var window: NSWindow?

    init(daemon: DaemonController, windowController: MainWindowController) {
        self.daemon = daemon
        windowModel = windowController.model
        model = UpdateModel(check: UpdateCheck(folders: daemon.folders), host: .init(
            text: { [windowModel] in windowModel.text },
            announce: { [weak windowController] in windowController?.announce($0) },
            canClose: {
                // Someone who went on with their photos must not see Verso close by itself.
                let others = NSApp.windows.filter { $0.identifier != .update }
                return NSApp.keyWindow?.identifier == .update && others.allSatisfy { $0.attachedSheet == nil }
            },
            finish: { [weak windowController] in
                await windowController?.finishSaving()
                await daemon.finishChanges()
            },
            // From the run loop: a task that waits here would keep what ends the app from running.
            quit: { NSApp.perform(#selector(NSApplication.terminate), with: nil, afterDelay: 0) }
        ))
        super.init()
    }

    /// Without a version, Verso looks for one.
    func show(_ release: UpdateCheck.Release? = nil) {
        if let release { model.show(release) } else { model.look() }
        NSApp.setActivationPolicy(.regular)
        if window == nil { makeWindow() }
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    private func makeWindow() {
        let view = UpdateView(model: model, windowModel: windowModel) { [weak self] in self?.window?.close() }
        let page = NSHostingController(rootView: view.readable())
        page.sizingOptions = .preferredContentSize
        let window = NSWindow(contentViewController: page)
        window.identifier = .update
        window.title = windowModel.text.updateWindow
        window.styleMask = [.titled, .closable]
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.center()
        self.window = window
    }

    func windowWillClose(_ notification: Notification) {
        window = nil
        daemon.hideFromDockWhenIdle()
    }
}

struct UpdateView: View {
    let model: UpdateModel
    let windowModel: WindowModel
    let close: () -> Void

    private var text: AppText { windowModel.text }

    var body: some View {
        HStack(alignment: .top, spacing: 16) {
            Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 64, height: 64).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 10) { content }
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(20)
        .frame(width: 480)
        .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder private var content: some View {
        switch model.step {
        case .looking:
            message(text.lookingForUpdates)
            ProgressView().progressViewStyle(.linear).accessibilityLabel(text.lookingForUpdates)
            buttons { cancel(text.cancel) { model.stop(); close() } }
        case .upToDate:
            message(text.upToDate, text.updateNote(UpdateCheck.current))
            buttons { main(text.ok, close) }
        case let .unknown(problem):
            message(text.updateUnknown, problem)
            buttons {
                cancel(text.close, close)
                main(text.tryAgain) { model.look() }
            }
        case let .found(release):
            let isHere = model.canInstall(release)
            message(
                text.updateAvailable(release.version),
                text.updateNote(UpdateCheck.current) + " " + (isHere ? text.updateReopens : text.updateByHand)
            )
            buttons {
                Button(text.skipVersion) { model.skip(release); close() }
                Spacer()
                cancel(text.later, close)
                main(isHere ? text.update : text.download) { model.install(release) }
            }
        case let .downloading(release, part):
            message(text.downloadingVersion(release.version))
            ProgressView(value: part).accessibilityLabel(text.downloadingVersion(release.version))
            if let size = release.update?.size {
                Text(text.downloaded(Int(Double(size) * part), of: size))
                    .monospacedDigit().foregroundStyle(.secondary)
            }
            buttons { cancel(text.cancel) { model.stop() } }
        case let .installing(release):
            message(text.installingVersion(release.version), text.updateReopens)
            ProgressView().progressViewStyle(.linear).accessibilityLabel(text.installingVersion(release.version))
        case let .ready(release):
            message(text.updateReady(release.version), text.updateReadyNote)
            buttons {
                cancel(text.later, close)
                main(text.restart) { Task { await model.restart(release) } }
            }
        case let .failed(release, problem):
            message(text.updateFailed, problem)
            buttons {
                Button(text.downloadWithBrowser) { model.download(release) }
                Spacer()
                cancel(text.close, close)
                main(text.tryAgain) { model.install(release) }
            }
        case let .byHand(release, address):
            message(
                address == nil ? text.downloadInBrowser : text.downloadNotOpened,
                [address, text.installSteps(release.url.lastPathComponent)].compactMap { $0 }.joined(separator: "\n\n")
            )
            buttons {
                cancel(text.later, close)
                main(text.quit) { model.quit() }
            }
        }
    }

    @ViewBuilder private func message(_ title: String, _ note: String? = nil) -> some View {
        Text(title).textStyle(.headline).accessibilityAddTraits(.isHeader)
        if let note { Text(note).textSelection(.enabled).fixedSize(horizontal: false, vertical: true) }
    }

    private func buttons(@ViewBuilder _ content: () -> some View) -> some View {
        HStack { content() }.frame(maxWidth: .infinity, alignment: .trailing).padding(.top, 6)
    }

    private func cancel(_ title: String, _ action: @escaping () -> Void) -> some View {
        Button(title, role: .cancel, action: action).keyboardShortcut(.cancelAction)
    }

    private func main(_ title: String, _ action: @escaping () -> Void) -> some View {
        Button(title, action: action).keyboardShortcut(.defaultAction)
    }
}
