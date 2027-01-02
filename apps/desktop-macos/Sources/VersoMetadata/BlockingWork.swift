import Foundation
import os

/// Runs Vision, Core ML, the decoding of photos and the shared core away from the threads of Swift concurrency.
///
/// They block their thread until other work is done, sometimes on those same few threads. When all
/// of them wait, nothing ever continues. Every call to Vision, and every long call to the core, from
/// asynchronous code goes through here.
public enum BlockingWork {
    private static let queue = DispatchQueue(
        label: "io.github.coredium98.Verso.blocking-work",
        attributes: .concurrent
    )

    /// The work keeps the priority of the caller. Callers limit how much of it runs at once.
    public static func run<Value: Sendable, Failure: Error>(
        _ work: @escaping @Sendable () throws(Failure) -> Value
    ) async throws(Failure) -> Value {
        let result: Result<Value, Failure> = await withCheckedContinuation { continuation in
            queue.async {
                continuation.resume(returning: Result(catching: work))
            }
        }
        return try result.get()
    }

    /// `nil` when the work takes longer than `patience`. Its thread cannot be stopped, so the work
    /// goes on alone and its answer is lost.
    static func run(
        within patience: DispatchTimeInterval,
        _ work: @escaping @Sendable () throws -> Void
    ) async throws -> Void? {
        let waiting = OSAllocatedUnfairLock<CheckedContinuation<Result<Void, any Error>?, Never>?>(initialState: nil)
        let result = await withCheckedContinuation { continuation in
            waiting.withLock { $0 = continuation }
            let answer = { @Sendable (result: Result<Void, any Error>?) in
                waiting.withLock { waiting in
                    waiting?.resume(returning: result)
                    waiting = nil
                }
            }
            queue.async { answer(Result(catching: work)) }
            queue.asyncAfter(deadline: .now() + patience) { answer(nil) }
        }
        return try result?.get()
    }
}
