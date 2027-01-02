import Foundation
import IOKit.ps

/// What the Mac has to spare for work that nobody waits for.
public struct PowerState: Equatable, Sendable {
    /// Why this work waits.
    public enum Wait: Equatable, Sendable {
        case power
        case cooling
    }

    public var isOnBattery: Bool
    public var isHot: Bool
    /// The person asked the Mac to save energy.
    public var savesEnergy: Bool

    public init(isOnBattery: Bool, isHot: Bool, savesEnergy: Bool) {
        self.isOnBattery = isOnBattery
        self.isHot = isHot
        self.savesEnergy = savesEnergy
    }

    public static var current: PowerState {
        let sources = IOPSCopyPowerSourcesInfo()?.takeRetainedValue()
        let source = sources.flatMap { IOPSGetProvidingPowerSourceType($0)?.takeUnretainedValue() } as String?
        return PowerState(
            isOnBattery: source == kIOPMBatteryPowerKey,
            isHot: ProcessInfo.processInfo.thermalState.rawValue >= ProcessInfo.ThermalState.serious.rawValue,
            savesEnergy: ProcessInfo.processInfo.isLowPowerModeEnabled
        )
    }

    public func wait(usesBattery: Bool) -> Wait? {
        if isHot { return .cooling }
        return isOnBattery && !usesBattery ? .power : nil
    }
}

/// Tells when the Mac is plugged in, gets warm, or starts to save energy. Nothing runs in between.
@MainActor
public final class PowerWatcher {
    private let changed: @MainActor (PowerState) -> Void
    private var source: CFRunLoopSource?
    private var observers: [any NSObjectProtocol] = []

    public init(_ changed: @escaping @MainActor (PowerState) -> Void) {
        self.changed = changed
        let context = Unmanaged.passUnretained(self).toOpaque()
        source = IOPSNotificationCreateRunLoopSource({ context in
            guard let context else { return }
            let watcher = Unmanaged<PowerWatcher>.fromOpaque(context).takeUnretainedValue()
            MainActor.assumeIsolated { watcher.tell() }
        }, context)?.takeRetainedValue()
        if let source { CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes) }
        observers = [ProcessInfo.thermalStateDidChangeNotification, .NSProcessInfoPowerStateDidChange].map { name in
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.tell() }
            }
        }
    }

    private func tell() { changed(.current) }

    /// To call before the watcher goes away.
    public func stop() {
        if let source { CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes) }
        source = nil
        observers.forEach(NotificationCenter.default.removeObserver)
        observers = []
    }
}
