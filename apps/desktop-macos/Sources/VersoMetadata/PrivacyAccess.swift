import AVFoundation
import Contacts
import Foundation
import Photos
import Speech

/// What macOS only opens to Verso when the person agrees.
public enum PrivacyAccess: CaseIterable, Sendable {
    case photos
    case contacts
    case microphone
    case speech

    public enum Status: Sendable {
        case notAsked
        case allowed
        case refused
    }

    public var status: Status {
        switch self {
        case .photos: Status(PHPhotoLibrary.authorizationStatus(for: .readWrite), .notDetermined, .authorized)
        case .contacts: Status(CNContactStore.authorizationStatus(for: .contacts), .notDetermined, .authorized)
        case .microphone: Status(AVCaptureDevice.authorizationStatus(for: .audio), .notDetermined, .authorized)
        case .speech: Status(SFSpeechRecognizer.authorizationStatus(), .notDetermined, .authorized)
        }
    }

    /// Shows the question of macOS the first time. Later, macOS only repeats the first answer.
    @discardableResult
    public func ask() async -> Status {
        guard status == .notAsked else { return status }
        switch self {
        case .photos: _ = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
        case .contacts: _ = try? await CNContactStore().requestAccess(for: .contacts)
        case .microphone: _ = await AVCaptureDevice.requestAccess(for: .audio)
        case .speech:
            await withCheckedContinuation { answer in
                SFSpeechRecognizer.requestAuthorization { _ in answer.resume() }
            }
        }
        return status
    }

    public func require() async throws {
        guard await ask() == .allowed else { throw PrivacyRefusal(access: self) }
    }

    /// The page of System Settings where the person can change the answer.
    public var settingsPage: URL? {
        // The names of the pages come from `TCCServiceList.plist`, in the privacy settings of macOS.
        let page = switch self {
        case .photos: "Privacy_Photos"
        case .contacts: "Privacy_Contacts"
        case .microphone: "Privacy_Microphone"
        case .speech: "Privacy_SpeechRecognition"
        }
        return URL(string: "x-apple.systempreferences:com.apple.preference.security?\(page)")
    }
}

/// Verso cannot do what was asked, because the person or their organization said no.
public struct PrivacyRefusal: Error {
    public let access: PrivacyAccess

    public init(access: PrivacyAccess) {
        self.access = access
    }
}

private extension PrivacyAccess.Status {
    init<Answer: Equatable>(_ answer: Answer, _ notAsked: Answer, _ allowed: Answer) {
        self = answer == notAsked ? .notAsked : answer == allowed ? .allowed : .refused
    }
}
