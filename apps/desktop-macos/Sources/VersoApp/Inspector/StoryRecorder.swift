import AVFoundation
import Foundation
import Observation
import VersoSystem

/// Listens to the story of a photo, and plays the voice that stays beside it.
@MainActor
@Observable
final class StoryRecorder: NSObject, AVAudioPlayerDelegate {
    private struct Voice: Decodable, Sendable {
        let path: String?
    }

    /// The recording beside the chosen photo.
    private(set) var voicePath: String?
    private(set) var isListening = false
    /// macOS can first ask for the microphone: what is said before is lost.
    private(set) var isStarting = false
    /// The voice is recorded too, and stays beside the photo.
    private(set) var keepsVoice = false
    private(set) var transcript = ""
    private(set) var isPlaying = false
    private(set) var duration = 0.0
    private(set) var position = 0.0

    @ObservationIgnored private let daemon: DaemonController
    @ObservationIgnored private let fail: (any Error) -> Void
    /// What was said, the photo it is about, and whether the voice was kept.
    @ObservationIgnored var onStory: (String, String, Bool) -> Void = { _, _, _ in }
    @ObservationIgnored private var photo: String?
    @ObservationIgnored private var player: AVAudioPlayer?
    @ObservationIgnored private var clock: Task<Void, Never>?
    @ObservationIgnored private var reading: Task<Void, Never>?

    init(daemon: DaemonController, fail: @escaping (any Error) -> Void) {
        self.daemon = daemon
        self.fail = fail
    }

    /// Another photo stops the recording, which stays with the photo that it is about.
    func choose(_ photo: String?) {
        guard photo != self.photo else { return }
        if isListening { stop() }
        closePlayer()
        self.photo = photo
        voicePath = nil
        readVoice()
    }

    func readVoice() {
        reading?.cancel()
        guard let photo else { return }
        reading = Task {
            let voice: Voice? = try? await daemon.folders.ask("getPhotoVoice", ["filePath": photo])
            guard !Task.isCancelled, photo == self.photo, voice?.path != voicePath else { return }
            closePlayer()
            voicePath = voice?.path
        }
    }

    // MARK: - Microphone

    func toggle() {
        isListening ? stop() : start()
    }

    private func start() {
        player?.pause()
        showPosition()
        transcript = ""
        isListening = true
        isStarting = true
        let photo = photo
        Task {
            do {
                keepsVoice = try await daemon.startStory(language: daemon.language, photo: photo)
                isStarting = false
                // The person already chose another photo.
                if photo != self.photo || !isListening { _ = await daemon.finishStory() }
            } catch {
                (isListening, isStarting) = (false, false)
                fail(error)
            }
        }
    }

    /// The last words take a moment to arrive. Another photo can be chosen by then.
    private func stop() {
        (isListening, isStarting) = (false, false)
        let photo = photo
        Task {
            let story = await daemon.finishStory()
            if story.isVoiceKept, photo == self.photo {
                closePlayer()
                readVoice()
            }
            if let photo { onStory(story.transcript, photo, story.isVoiceKept) }
        }
    }

    func hear(_ event: VoiceTranscriptEventDTO) {
        if isListening { transcript = event.transcript }
    }

    // MARK: - Recording

    func play() {
        do {
            if player == nil, let voicePath {
                let player = try AVAudioPlayer(contentsOf: URL(fileURLWithPath: voicePath))
                player.delegate = self
                duration = player.duration
                self.player = player
            }
            guard let player else { return }
            if player.isPlaying { player.pause() } else { player.play() }
            showPosition()
        } catch {
            fail(PlainFailure(message: AppText(language: daemon.language).voiceNotPlayable))
        }
    }

    func move(to seconds: Double) {
        player?.currentTime = seconds
        position = seconds
    }

    func close() {
        if isListening { stop() }
        closePlayer()
        reading?.cancel()
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in showPosition() }
    }

    private func showPosition() {
        clock?.cancel()
        isPlaying = player?.isPlaying == true
        position = player?.currentTime ?? 0
        guard isPlaying else { return }
        clock = Task {
            while !Task.isCancelled, let player {
                position = player.currentTime
                try? await Task.sleep(for: .milliseconds(200))
            }
        }
    }

    private func closePlayer() {
        player?.stop()
        player = nil
        showPosition()
    }
}
