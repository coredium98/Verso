import AppKit
import VersoSystem

/// Tells the core when a disk comes or leaves, and when some time passed. The core decides whether to back up.
@MainActor
final class AutomaticBackup {
    /// Called after each look: a backup may have started, or its disk may be gone.
    let looks = Observers<Void>()

    private let folders: WatchedFolders
    private var tokens: [any NSObjectProtocol] = []
    private var timer: Timer?

    init(folders: WatchedFolders) {
        self.folders = folders
    }

    func start() {
        stop()
        tokens = [
            observe(NSWorkspace.didMountNotification) { [weak self] _ in await self?.look() },
            observe(NSWorkspace.didUnmountNotification) { [weak self] _ in await self?.look() },
            observe(NSWorkspace.willUnmountNotification) { [weak self] disk in
                guard let disk else { return }
                await self?.release(disk)
            },
        ]
        let timer = Timer(timeInterval: 5 * 60, repeats: true) { [weak self] _ in
            Task { await self?.look() }
        }
        // macOS can wait a little to wake the Mac once for several apps.
        timer.tolerance = 60
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
        Task { await look() }
    }

    func stop() {
        timer?.invalidate()
        timer = nil
        for token in tokens {
            NSWorkspace.shared.notificationCenter.removeObserver(token)
        }
        tokens = []
    }

    func look() async {
        if await folders.backUpIfDue() {
            folders.pushSnapshot()
        }
        looks.send(())
    }

    /// The Finder is about to eject this disk.
    func release(_ disk: URL) async {
        await folders.releaseBackupDisk(disk)
    }

    private func observe(
        _ name: Notification.Name, _ act: @escaping @MainActor (URL?) async -> Void
    ) -> any NSObjectProtocol {
        NSWorkspace.shared.notificationCenter.addObserver(forName: name, object: nil, queue: .main) { event in
            let disk = event.userInfo?[NSWorkspace.volumeURLUserInfoKey] as? URL
            Task { await act(disk) }
        }
    }
}
