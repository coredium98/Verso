import AppKit
import Observation

/// Where an update is, from the question to GitHub until Verso opens again.
@MainActor
@Observable
final class UpdateModel {
    enum Step: Equatable {
        case looking
        case upToDate
        case unknown(String)
        case found(UpdateCheck.Release)
        case downloading(UpdateCheck.Release, Double)
        case installing(UpdateCheck.Release)
        /// The person does something else in Verso: they choose when it closes.
        case ready(UpdateCheck.Release)
        case failed(UpdateCheck.Release, String)
        /// The browser downloads the installer. The address is there when it did not open.
        case byHand(UpdateCheck.Release, address: String?)
    }

    /// What the update needs from the rest of Verso.
    struct Host {
        let text: () -> AppText
        /// `nil` when nothing is new, or when the person does not want it.
        let announce: (UpdateCheck.Release?) -> Void
        /// Nobody is in the middle of something.
        let canClose: () -> Bool
        /// What the person typed is in the photos.
        let finish: () async -> Void
        let quit: () -> Void
    }

    private(set) var step = Step.looking

    @ObservationIgnored private let check: UpdateCheck
    @ObservationIgnored private let app: URL
    @ObservationIgnored private let host: Host
    @ObservationIgnored private var work: Task<Void, Never>?
    @ObservationIgnored private var fetched: (update: AppUpdate, folder: URL, new: URL)?

    init(check: UpdateCheck, app: URL = Bundle.main.bundleURL, host: Host) {
        self.check = check
        self.app = app
        self.host = host
    }

    /// An update that is on its way goes on.
    var isBusy: Bool {
        switch step {
        case .downloading, .installing, .ready: true
        default: false
        }
    }

    func canInstall(_ release: UpdateCheck.Release) -> Bool { release.update != nil && AppUpdate.canReplace(app) }

    func show(_ release: UpdateCheck.Release) {
        if !isBusy { step = .found(release) }
    }

    func look() {
        guard !isBusy else { return }
        work?.cancel()
        step = .looking
        work = Task {
            do {
                let release = try await check.look()
                guard !Task.isCancelled else { return }
                host.announce(release)
                step = release.map(Step.found) ?? .upToDate
            } catch {
                if !Task.isCancelled { step = .unknown(host.text().message(for: error)) }
            }
        }
    }

    /// Downloads the new version, puts it in the place of this one, then opens it.
    func install(_ release: UpdateCheck.Release) {
        guard !isBusy else { return }
        guard let file = release.update, canInstall(release) else { return download(release) }
        step = .downloading(release, 0)
        let update = AppUpdate(file: file, version: release.version, app: app)
        work = Task {
            do {
                let folder = try update.makeFolder()
                do {
                    let new = try await update.fetch(in: folder) { part in Task { @MainActor in self.advance(release, part) } }
                    fetched = (update, folder, new)
                } catch {
                    try? FileManager.default.removeItem(at: folder)
                    throw error
                }
                guard host.canClose() else { return step = .ready(release) }
                await restart(release)
            } catch {
                step = Task.isCancelled ? .found(release) : .failed(release, host.text().message(for: error))
            }
        }
    }

    private func advance(_ release: UpdateCheck.Release, _ part: Double) {
        if case .downloading = step { step = .downloading(release, part) }
    }

    func restart(_ release: UpdateCheck.Release) async {
        guard let (update, folder, new) = fetched else { return }
        step = .installing(release)
        fetched = nil
        defer { try? FileManager.default.removeItem(at: folder) }
        await host.finish()
        do {
            try update.install(new)
            try update.openWhenClosed()
            host.quit()
        } catch {
            step = .failed(release, host.text().message(for: error))
        }
    }

    func stop() { work?.cancel() }

    /// Without what it takes to check the file, or to replace the app, the browser does it.
    func download(_ release: UpdateCheck.Release) {
        let isOpen = NSWorkspace.shared.open(release.url)
        step = .byHand(release, address: isOpen ? nil : release.url.absoluteString)
    }

    func skip(_ release: UpdateCheck.Release) {
        check.skipped = release.version
        host.announce(nil)
    }

    func quit() { host.quit() }
}
