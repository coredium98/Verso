import AVFoundation
import Foundation
import Speech

public struct VoiceDictationStartResultDTO: Codable, Sendable, Equatable {
    public let started: Bool
    public let error: String?

    public init(started: Bool, error: String? = nil) {
        self.started = started
        self.error = error
    }
}

public struct VoiceDictationStopResultDTO: Codable, Sendable, Equatable {
    public let transcript: String

    public init(transcript: String) {
        self.transcript = transcript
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

    public init() {}

    public func startDictation(language: String) async -> VoiceDictationStartResultDTO {
        if isRecording {
            _ = stopDictation()
        }

        let speechStatus = await Self.requestSpeechAuthorization()
        guard speechStatus == .authorized else {
            let msg = language == "en"
                ? "Speech recognition permission was not granted in System Settings > Privacy & Security."
                : "L'autorisation de reconnaissance vocale n'est pas activée dans Réglages Système > Confidentialité et sécurité."
            return VoiceDictationStartResultDTO(started: false, error: msg)
        }

        let micGranted = await AVCaptureDevice.requestAccess(for: .audio)
        guard micGranted else {
            let msg = language == "en"
                ? "Microphone access was not granted in System Settings > Privacy & Security."
                : "L'accès au microphone n'est pas autorisé dans Réglages Système > Confidentialité et sécurité."
            return VoiceDictationStartResultDTO(started: false, error: msg)
        }

        let localeID = language == "en" ? "en-US" : "fr-CA"
        let fallbackLocaleID = language == "en" ? "en-GB" : "fr-FR"
        let recognizer = SFSpeechRecognizer(locale: Locale(identifier: localeID))
            ?? SFSpeechRecognizer(locale: Locale(identifier: fallbackLocaleID))

        guard let recognizer, recognizer.isAvailable else {
            let msg = language == "en"
                ? "Local speech recognizer is currently unavailable on this Mac."
                : "Le moteur vocal local n'est pas disponible sur ce Mac pour le moment."
            return VoiceDictationStartResultDTO(started: false, error: msg)
        }

        guard recognizer.supportsOnDeviceRecognition else {
            let msg = language == "en"
                ? "On-device offline speech model is not installed for this language in macOS System Settings > Keyboard > Dictation."
                : "Le modèle vocal hors-ligne n'est pas encore téléchargé pour cette langue dans Réglages Système > Clavier > Dictée."
            return VoiceDictationStartResultDTO(started: false, error: msg)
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
            let msg = language == "en"
                ? "No active audio input device detected."
                : "Aucun microphone actif détecté sur ce Mac."
            return VoiceDictationStartResultDTO(started: false, error: msg)
        }

        latestTranscript = ""
        inputNode.removeTap(onBus: 0)
        inputNode.installTap(onBus: 0, bufferSize: 1024, format: recordingFormat) { buffer, _ in
            request.append(buffer)
        }

        engine.prepare()
        do {
            try engine.start()
        } catch {
            inputNode.removeTap(onBus: 0)
            return VoiceDictationStartResultDTO(started: false, error: error.localizedDescription)
        }

        self.audioEngine = engine
        self.recognitionRequest = request
        self.isRecording = true

        self.recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
            let text = result?.bestTranscription.formattedString
            let finalFlag = result?.isFinal ?? (error != nil)
            Task { @MainActor [weak self] in
                guard let self else { return }
                if let text, !text.isEmpty {
                    self.latestTranscript = text
                    self.onTranscriptUpdate?(VoiceTranscriptEventDTO(transcript: text, isFinal: finalFlag))
                } else if finalFlag {
                    self.onTranscriptUpdate?(VoiceTranscriptEventDTO(transcript: self.latestTranscript, isFinal: true))
                }
            }
        }

        return VoiceDictationStartResultDTO(started: true, error: nil)
    }

    public func stopDictation() -> VoiceDictationStopResultDTO {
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

        return VoiceDictationStopResultDTO(transcript: latestTranscript.trimmingCharacters(in: .whitespacesAndNewlines))
    }

    private nonisolated static func requestSpeechAuthorization() async -> SFSpeechRecognizerAuthorizationStatus {
        let current = SFSpeechRecognizer.authorizationStatus()
        if current != .notDetermined {
            return current
        }
        return await withCheckedContinuation { cont in
            SFSpeechRecognizer.requestAuthorization { status in
                cont.resume(returning: status)
            }
        }
    }
}
