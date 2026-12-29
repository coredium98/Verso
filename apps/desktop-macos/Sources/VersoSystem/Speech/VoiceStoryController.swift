import AVFoundation
import Foundation
import Speech
import VersoMetadata

public struct VoiceDictationStartResultDTO: Codable, Sendable, Equatable {
    public let started: Bool
    /// The voice is also recorded, to stay beside the photo.
    public let keepsVoice: Bool
    public let error: String?

    public init(started: Bool, keepsVoice: Bool = false, error: String? = nil) {
        self.started = started
        self.keepsVoice = keepsVoice
        self.error = error
    }
}

/// Why the Mac cannot listen.
public enum VoiceDictationFailure: Error {
    case recognizerUnavailable
    case languageNotInstalled
    case noMicrophone
}

public struct VoiceDictationStopResultDTO: Codable, Sendable, Equatable {
    public let transcript: String
    public let isVoiceKept: Bool

    public init(transcript: String, isVoiceKept: Bool = false) {
        self.transcript = transcript
        self.isVoiceKept = isVoiceKept
    }
}

/// What a person said about a photo.
public struct SpokenStory: Sendable {
    public let transcript: String
    /// The photo that the recording belongs to.
    public let photo: String?
    let recorder: VoiceRecorder?

    /// The recording as a temporary file, which the caller removes.
    public func recording() async throws -> URL? {
        try await recorder?.finish()
    }
}

public struct VoiceTranscriptEventDTO: Codable, Sendable, Equatable {
    public let transcript: String
    public let isFinal: Bool

    public init(transcript: String, isFinal: Bool) {
        self.transcript = transcript
        self.isFinal = isFinal
    }
}

/// 100% on-device speech dictation controller (`requiresOnDeviceRecognition = true`).
/// Never transmits audio off the user's Mac.
@MainActor
public final class VoiceStoryController {
    public static let shared = VoiceStoryController()

    public var onTranscriptUpdate: ((VoiceTranscriptEventDTO) -> Void)?

    private var audioEngine: AVAudioEngine?
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var latestTranscript: String = ""
    private var isRecording = false
    private var recorder: VoiceRecorder?
    private var photo: String?

    public init() {}

    /// Listens until `stopDictation`. With a photo, the voice is recorded too. Returns whether it is.
    public func startDictation(language: String, recordingFor photo: String?) async throws -> Bool {
        try await PrivacyAccess.speech.require()
        try await PrivacyAccess.microphone.require()

        let localeID = language == "en" ? "en-US" : "fr-CA"
        let fallbackLocaleID = language == "en" ? "en-GB" : "fr-FR"
        let recognizer = SFSpeechRecognizer(locale: Locale(identifier: localeID))
            ?? SFSpeechRecognizer(locale: Locale(identifier: fallbackLocaleID))

        guard let recognizer, recognizer.isAvailable else {
            throw VoiceDictationFailure.recognizerUnavailable
        }

        guard recognizer.supportsOnDeviceRecognition else {
            throw VoiceDictationFailure.languageNotInstalled
        }

        let engine = AVAudioEngine()
        let request = SFSpeechAudioBufferRecognitionRequest()
        // Strict privacy invariant: never allow cloud speech fallback.
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = true
        if #available(macOS 13.0, *) {
            request.addsPunctuation = true
        }

        let inputNode = engine.inputNode
        let recordingFormat = inputNode.outputFormat(forBus: 0)
        guard recordingFormat.sampleRate > 0, recordingFormat.channelCount > 0 else {
            throw VoiceDictationFailure.noMicrophone
        }

        latestTranscript = ""
        inputNode.removeTap(onBus: 0)
        // Without room for the recording, the person can still dictate.
        let recorder = photo == nil ? nil : try? VoiceRecorder(format: recordingFormat)
        Self.listen(to: inputNode, format: recordingFormat, request: request, recorder: recorder)

        engine.prepare()
        do {
            try engine.start()
        } catch {
            inputNode.removeTap(onBus: 0)
            throw error
        }

        self.audioEngine = engine
        self.recognitionRequest = request
        self.isRecording = true
        self.recorder = recorder
        self.photo = photo

        self.recognitionTask = Self.recognize(request, with: recognizer) { [weak self] text, isFinal in
            guard let self else { return }
            if let text, !text.isEmpty {
                self.latestTranscript = text
                self.onTranscriptUpdate?(VoiceTranscriptEventDTO(transcript: text, isFinal: isFinal))
            } else if isFinal {
                self.onTranscriptUpdate?(VoiceTranscriptEventDTO(transcript: self.latestTranscript, isFinal: true))
            }
        }
        return recorder != nil
    }

    /// The sound system calls this block on its own thread, so it must not belong to the main actor.
    nonisolated static func listen(
        to input: AVAudioNode,
        format: AVAudioFormat,
        request: SFSpeechAudioBufferRecognitionRequest,
        recorder: VoiceRecorder?
    ) {
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
            request.append(buffer)
            recorder?.append(buffer)
        }
    }

    /// The recognizer can also answer on another thread.
    private nonisolated static func recognize(
        _ request: SFSpeechAudioBufferRecognitionRequest,
        with recognizer: SFSpeechRecognizer,
        onText: @escaping @MainActor @Sendable (String?, Bool) -> Void
    ) -> SFSpeechRecognitionTask {
        recognizer.recognitionTask(with: request) { result, error in
            let text = result?.bestTranscription.formattedString
            let isFinal = result?.isFinal ?? (error != nil)
            Task { @MainActor in onText(text, isFinal) }
        }
    }

    public func stopDictation() -> SpokenStory {
        if let engine = audioEngine {
            if engine.isRunning {
                engine.stop()
            }
            engine.inputNode.removeTap(onBus: 0)
        }
        recognitionRequest?.endAudio()
        recognitionTask?.finish()

        audioEngine = nil
        recognitionRequest = nil
        recognitionTask = nil
        isRecording = false
        defer {
            recorder = nil
            photo = nil
        }
        let transcript = latestTranscript.trimmingCharacters(in: .whitespacesAndNewlines)
        return SpokenStory(transcript: transcript, photo: photo, recorder: recorder)
    }
}
