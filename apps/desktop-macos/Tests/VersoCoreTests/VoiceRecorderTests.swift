import AVFoundation
import Foundation
import Speech
import Testing
@testable import VersoMetadata
@testable import VersoSystem

@Suite("Voice beside a photo")
@MainActor
struct VoiceRecorderTests {
    /// A tone, in the pieces that a microphone gives.
    private func record(seconds: Double) async throws -> URL? {
        let format = try #require(AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 1))
        let recorder = try VoiceRecorder(format: format)
        let buffer = try #require(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4_800))
        buffer.frameLength = 4_800
        let samples = try #require(buffer.floatChannelData?[0])
        for frame in 0..<4_800 {
            samples[frame] = 0.4 * sin(Float(frame) * 2 * .pi * 440 / 48_000)
        }
        for _ in 0..<Int(seconds * 10) { recorder.append(buffer) }
        return try await recorder.finish()
    }

    private func seconds(of recording: URL) throws -> Double {
        let sound = try AVAudioFile(forReading: recording)
        return Double(sound.length) / sound.fileFormat.sampleRate
    }

    @Test("Compresses what was said, and ignores a button pressed by mistake")
    func compressesTheRecording() async throws {
        let recording = try #require(await record(seconds: 3))
        defer { try? FileManager.default.removeItem(at: recording) }
        #expect(recording.pathExtension == "m4a")
        let duration = try seconds(of: recording)
        #expect(abs(duration - 3) < 0.2, "\(duration)")
        #expect(try await record(seconds: 0.5) == nil)
    }

    @Test("Records what the sound system plays, from its own thread")
    func listensToTheSoundSystem() async throws {
        let format = try #require(AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 1))
        let engine = AVAudioEngine()
        // Without a microphone or a loudspeaker: the test asks for the sound itself.
        try engine.enableManualRenderingMode(.offline, format: format, maximumFrameCount: 4_096)
        let player = AVAudioPlayerNode()
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: format)
        let recorder = try VoiceRecorder(format: format)
        VoiceStoryController.listen(
            to: player,
            format: player.outputFormat(forBus: 0),
            request: SFSpeechAudioBufferRecognitionRequest(),
            recorder: recorder
        )
        try engine.start()
        let sound = try #require(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 96_000))
        sound.frameLength = 96_000
        player.scheduleBuffer(sound, completionHandler: nil)
        player.play()
        let rendered = try #require(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4_096))
        while engine.manualRenderingSampleTime < 96_000 {
            _ = try engine.renderOffline(4_096, to: rendered)
            // The sound arrives later, at the pace of a voice.
            try await Task.sleep(for: .milliseconds(20))
        }
        engine.stop()
        player.removeTap(onBus: 0)
        let recording = try #require(await recorder.finish())
        defer { try? FileManager.default.removeItem(at: recording) }
        #expect(try seconds(of: recording) > 1.5)
    }

    @Test("Keeps the recording beside its photo, and does not lose it when that is refused")
    func keepsTheRecording() async throws {
        let base = FileManager.default.temporaryDirectory
            .appendingPathComponent("VersoVoice-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: base) }
        let album = base.appendingPathComponent("Photos/Chalet", isDirectory: true)
        try FileManager.default.createDirectory(at: album, withIntermediateDirectories: true)
        try Data("photo".utf8).write(to: album.appendingPathComponent("Chalet-1.jpg"))
        let folders = WatchedFolders(core: makeSharedCore(in: base.appendingPathComponent("Support")))
        defer { folders.stop() }
        // The core resolves links, and the interface uses its paths.
        let id = try #require(await folders.add([base.appendingPathComponent("Photos")]))
        let photo = try #require(folders.folder(id)).url.appendingPathComponent("Chalet/Chalet-1.jpg")

        let first = try #require(await record(seconds: 1.5))
        #expect(await folders.keepVoice(first, beside: photo.path))
        #expect(!FileManager.default.fileExists(atPath: first.path))
        let voice = album.appendingPathComponent("Chalet-1.m4a")
        #expect(FileManager.default.fileExists(atPath: voice.path))

        let second = try #require(await record(seconds: 1.5))
        defer { try? FileManager.default.removeItem(at: second) }
        #expect(await folders.keepVoice(second, beside: "/elsewhere/a.jpg") == false)
        #expect(FileManager.default.fileExists(atPath: second.path))
    }
}
