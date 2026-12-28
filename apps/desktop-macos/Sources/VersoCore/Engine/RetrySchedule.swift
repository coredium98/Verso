import Foundation

/// Decides when a folder that still holds unfinished files is looked at again.
///
/// A copy normally ends within seconds. A leftover `.part` or empty file never does, so each wait is
/// longer than the previous one and the retries stop. The next real change in the folder starts over.
public struct RetrySchedule: Sendable {
    public static let firstDelay: TimeInterval = 0.75
    public static let maximumAttempts = 10

    private var attempts: [String: Int] = [:]
    private var waiting: Set<String> = []

    public init() {}

    /// Call when something changed in the folder.
    public mutating func reset(_ directory: String) {
        attempts[directory] = nil
    }

    /// The wait before the next look, or `nil` when one is already planned or it is time to give up.
    public mutating func nextDelay(for directory: String) -> TimeInterval? {
        let attempt = attempts[directory, default: 0]
        guard attempt < Self.maximumAttempts, waiting.insert(directory).inserted else { return nil }
        attempts[directory] = attempt + 1
        return Self.firstDelay * pow(2, Double(attempt))
    }

    /// Call when a planned look begins.
    public mutating func begin(_ directory: String) {
        waiting.remove(directory)
    }
}
