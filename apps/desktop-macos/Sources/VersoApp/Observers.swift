import Foundation

/// The parts of the app that follow something that changes.
@MainActor
final class Observers<Event> {
    /// Stops the calls to one of them.
    struct Observation {
        fileprivate let stop: @MainActor () -> Void

        @MainActor
        func cancel() {
            stop()
        }
    }

    private var handlers: [UUID: (Event) -> Void] = [:]

    /// The handler is called until the observation is cancelled.
    @discardableResult
    func add(_ handler: @escaping (Event) -> Void) -> Observation {
        let id = UUID()
        handlers[id] = handler
        return Observation { [weak self] in self?.handlers[id] = nil }
    }

    func send(_ event: Event) {
        handlers.values.forEach { $0(event) }
    }
}
