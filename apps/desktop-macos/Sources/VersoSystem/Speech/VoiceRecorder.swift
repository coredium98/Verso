import AVFoundation
import Foundation

/// Writes what the microphone hears in a temporary file.
///
/// The sound is first kept as it comes, so nothing is lost when the app stops in the middle. It is
/// compressed once the person has finished.
final class VoiceRecorder: @unchecked Sendable {
    /// The sound system calls `append` from its own thread.
    private let lock = NSLock()
    private var file: AVAudioFile?
    private var framesWritten: AVAudioFramePosition = 0
    private let sampleRate: Double
    private let source: URL

    /// Shorter than this, the person only pressed the button by mistake.
    private static let shortestSeconds = 1.0

    init(format: AVAudioFormat) throws {
        sampleRate = format.sampleRate
        source = Self.temporaryFile(extension: "caf")
        let settings: [String: Any] = [
            AVFormatIDKey: kAudioFormatLinearPCM,
            AVSampleRateKey: format.sampleRate,
            AVNumberOfChannelsKey: format.channelCount,
            AVLinearPCMBitDepthKey: 16,
            AVLinearPCMIsFloatKey: false,
            AVLinearPCMIsBigEndianKey: false,
        ]
        file = try AVAudioFile(
            forWriting: source,
            settings: settings,
            commonFormat: format.commonFormat,
            interleaved: format.isInterleaved
        )
    }

    func append(_ buffer: AVAudioPCMBuffer) {
        lock.withLock {
            guard let file, (try? file.write(from: buffer)) != nil else { return }
            framesWritten += AVAudioFramePosition(buffer.frameLength)
        }
    }

    /// The compressed recording, or nothing when it is too short. The caller removes the file.
    func finish() async throws -> URL? {
        let seconds = lock.withLock {
            file = nil
            return Double(framesWritten) / sampleRate
        }
        guard seconds >= Self.shortestSeconds else {
            try? FileManager.default.removeItem(at: source)
            return nil
        }
        let sound = AVURLAsset(url: source)
        guard let export = AVAssetExportSession(asset: sound, presetName: AVAssetExportPresetAppleM4A) else {
            throw CocoaError(.fileWriteUnknown)
        }
        let compressed = Self.temporaryFile(extension: "m4a")
        export.outputURL = compressed
        export.outputFileType = .m4a
        await export.export()
        guard export.status == .completed else {
            throw export.error ?? CocoaError(.fileWriteUnknown)
        }
        try? FileManager.default.removeItem(at: source)
        return compressed
    }

    private static func temporaryFile(extension: String) -> URL {
        FileManager.default.temporaryDirectory
            .appendingPathComponent("Verso-voice-\(UUID().uuidString)")
            .appendingPathExtension(`extension`)
    }
}
