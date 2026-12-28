import Contacts
import CoreGraphics
import Foundation
import ImageIO

public struct ContactFaceCropDTO: Codable, Sendable, Equatable {
    public let x: Double
    public let y: Double
    public let width: Double
    public let height: Double

    public init(x: Double, y: Double, width: Double, height: Double) {
        self.x = x
        self.y = y
        self.width = width
        self.height = height
    }
}

public struct CreateContactPayloadDTO: Codable, Sendable, Equatable {
    public let givenName: String
    public let familyName: String?
    public let nickname: String?
    public let email: String?
    public let phone: String?
    public let photoFilePath: String?
    public let faceCrop: ContactFaceCropDTO?

    public init(
        givenName: String,
        familyName: String? = nil,
        nickname: String? = nil,
        email: String? = nil,
        phone: String? = nil,
        photoFilePath: String? = nil,
        faceCrop: ContactFaceCropDTO? = nil
    ) {
        self.givenName = givenName
        self.familyName = familyName
        self.nickname = nickname
        self.email = email
        self.phone = phone
        self.photoFilePath = photoFilePath
        self.faceCrop = faceCrop
    }
}

public struct CreateContactResultDTO: Codable, Sendable, Equatable {
    public let created: Bool
    public let alreadyExists: Bool
    public let displayName: String
    public let contactIdentifier: String?
    public let error: String?

    public init(
        created: Bool,
        alreadyExists: Bool,
        displayName: String,
        contactIdentifier: String? = nil,
        error: String? = nil
    ) {
        self.created = created
        self.alreadyExists = alreadyExists
        self.displayName = displayName
        self.contactIdentifier = contactIdentifier
        self.error = error
    }
}

/// 100% local Apple Contacts writer using native Contacts.framework (`CNMutableContact` + `CNSaveRequest`).
/// Never touches `CNMutableContact.note` (which requires a restricted App Store entitlement).
public enum AppleContactsService {
    public static func buildDisplayName(
        givenName: String,
        familyName: String?,
        nickname: String?
    ) -> String {
        let given = givenName.trimmingCharacters(in: .whitespacesAndNewlines)
        let family = (familyName ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let nick = (nickname ?? "").trimmingCharacters(in: .whitespacesAndNewlines)

        let full = [given, family].filter { !$0.isEmpty }.joined(separator: " ")
        return full.isEmpty ? nick : full
    }

    public static func normalizedComparisonKey(_ raw: String) -> String {
        raw
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .folding(options: [.caseInsensitive, .diacriticInsensitive], locale: .current)
            .replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
    }

    /// Asks the person the first time.
    static func hasAccess() async -> Bool {
        switch CNContactStore.authorizationStatus(for: .contacts) {
        case .authorized: true
        case .notDetermined: (try? await CNContactStore().requestAccess(for: .contacts)) ?? false
        default: false
        }
    }

    /// Builds a `CNMutableContact` populated from validated fields plus an optional face-cropped JPEG avatar.
    public static func buildMutableContact(from payload: CreateContactPayloadDTO) -> CNMutableContact {
        let contact = CNMutableContact()
        contact.givenName = payload.givenName.trimmingCharacters(in: .whitespacesAndNewlines)
        contact.familyName = (payload.familyName ?? "").trimmingCharacters(in: .whitespacesAndNewlines)

        let cleanNick = (payload.nickname ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !cleanNick.isEmpty {
            contact.nickname = cleanNick
        }

        let cleanEmail = (payload.email ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !cleanEmail.isEmpty {
            contact.emailAddresses = [
                CNLabeledValue(label: CNLabelHome, value: cleanEmail as NSString),
            ]
        }

        let cleanPhone = (payload.phone ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !cleanPhone.isEmpty {
            contact.phoneNumbers = [
                CNLabeledValue(label: CNLabelPhoneNumberMain, value: CNPhoneNumber(stringValue: cleanPhone)),
            ]
        }

        if let photoPath = payload.photoFilePath?.trimmingCharacters(in: .whitespacesAndNewlines),
           !photoPath.isEmpty,
           let jpegData = buildAvatarJPEGData(filePath: photoPath, faceCrop: payload.faceCrop) {
            contact.imageData = jpegData
        }

        return contact
    }

    /// Crops a head-and-shoulders square portrait around `faceCrop` (or image center) and encodes a 400x400 JPEG for Apple Contacts.
    public static func buildAvatarJPEGData(
        filePath: String,
        faceCrop: ContactFaceCropDTO?,
        outputSize: Int = 400
    ) -> Data? {
        guard let cgImage = FaceDetector.decodeUprightCGImage(inFilePath: filePath, maxPixelSize: 1024) else {
            return nil
        }
        let imgW = CGFloat(cgImage.width)
        let imgH = CGFloat(cgImage.height)
        guard imgW >= 16, imgH >= 16 else { return nil }

        let cropRect: CGRect
        if let fc = faceCrop, fc.width > 0.01, fc.height > 0.01 {
            let cx = CGFloat(min(max(fc.x, 0.0), 1.0)) * imgW
            let cy = CGFloat(min(max(fc.y, 0.0), 1.0)) * imgH
            let rawSide = max(CGFloat(fc.width) * imgW, CGFloat(fc.height) * imgH) * 1.65
            let side = min(min(imgW, imgH), max(48.0, rawSide))
            let originX = min(max(0.0, cx - side * 0.5), imgW - side)
            let originY = min(max(0.0, cy - side * 0.5), imgH - side)
            cropRect = CGRect(x: originX, y: originY, width: side, height: side).integral
        } else {
            let side = min(imgW, imgH)
            cropRect = CGRect(
                x: (imgW - side) * 0.5,
                y: (imgH - side) * 0.5,
                width: side,
                height: side
            ).integral
        }

        guard cropRect.width >= 16, cropRect.height >= 16,
              let cropped = cgImage.cropping(to: cropRect) else {
            return nil
        }

        let targetDim = max(64, min(640, outputSize))
        guard let ctx = CGContext(
            data: nil,
            width: targetDim,
            height: targetDim,
            bitsPerComponent: 8,
            bytesPerRow: targetDim * 4,
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else {
            return nil
        }
        ctx.interpolationQuality = .high
        ctx.draw(cropped, in: CGRect(x: 0, y: 0, width: targetDim, height: targetDim))
        guard let scaled = ctx.makeImage() else { return nil }

        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(
            data as CFMutableData,
            "public.jpeg" as CFString,
            1,
            nil
        ) else {
            return nil
        }
        let opts: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: 0.88]
        CGImageDestinationAddImage(dest, scaled, opts as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { return nil }
        return data as Data
    }

    /// Creates a new Apple Contact in the user's default Contacts container (iCloud or On My Mac),
    /// returning an existing match cleanly if a contact with the same full name already exists.
    public static func createContact(
        _ payload: CreateContactPayloadDTO,
        language: String = "fr"
    ) async -> CreateContactResultDTO {
        let isEN = language == "en"
        let displayName = buildDisplayName(
            givenName: payload.givenName,
            familyName: payload.familyName,
            nickname: payload.nickname
        )
        guard !displayName.isEmpty else {
            return CreateContactResultDTO(
                created: false,
                alreadyExists: false,
                displayName: "",
                error: isEN ? "Please enter at least a first name." : "Saisis au moins un prénom."
            )
        }

        let wasAsked = CNContactStore.authorizationStatus(for: .contacts) != .notDetermined
        guard await hasAccess() else {
            if !wasAsked {
                return CreateContactResultDTO(
                    created: false,
                    alreadyExists: false,
                    displayName: displayName,
                    error: isEN
                        ? "Apple Contacts permission was denied. Enable Verso in System Settings > Privacy & Security > Contacts."
                        : "Accès à Contacts Apple refusé. Active Verso dans Réglages Système > Confidentialité et sécurité > Contacts."
                )
            }
            return CreateContactResultDTO(
                created: false,
                alreadyExists: false,
                displayName: displayName,
                error: isEN
                    ? "Apple Contacts permission is required. Enable Verso in System Settings > Privacy & Security > Contacts."
                    : "L'autorisation Contacts Apple est requise. Active Verso dans Réglages Système > Confidentialité et sécurité > Contacts."
            )
        }

        return await Task.detached(priority: .userInitiated) { () -> CreateContactResultDTO in
            let localStore = CNContactStore()
            let targetKey = normalizedComparisonKey(displayName)

            // Check for an existing exact contact match to prevent duplicate Apple Contact cards
            let keys: [CNKeyDescriptor] = [
                CNContactIdentifierKey as CNKeyDescriptor,
                CNContactGivenNameKey as CNKeyDescriptor,
                CNContactFamilyNameKey as CNKeyDescriptor,
                CNContactNicknameKey as CNKeyDescriptor,
            ]
            let fetchReq = CNContactFetchRequest(keysToFetch: keys)
            var matchedExisting: (id: String, name: String)?
            try? localStore.enumerateContacts(with: fetchReq) { existing, stop in
                let existingFull = buildDisplayName(
                    givenName: existing.givenName,
                    familyName: existing.familyName,
                    nickname: existing.nickname
                )
                if normalizedComparisonKey(existingFull) == targetKey {
                    matchedExisting = (existing.identifier, existingFull)
                    stop.pointee = true
                }
            }

            if let existing = matchedExisting {
                return CreateContactResultDTO(
                    created: false,
                    alreadyExists: true,
                    displayName: existing.name,
                    contactIdentifier: existing.id,
                    error: nil
                )
            }

            let mutableContact = buildMutableContact(from: payload)
            let saveRequest = CNSaveRequest()
            let defaultContainer = localStore.defaultContainerIdentifier()
            saveRequest.add(
                mutableContact,
                toContainerWithIdentifier: defaultContainer.isEmpty ? nil : defaultContainer
            )

            do {
                try localStore.execute(saveRequest)
                return CreateContactResultDTO(
                    created: true,
                    alreadyExists: false,
                    displayName: displayName,
                    contactIdentifier: mutableContact.identifier,
                    error: nil
                )
            } catch {
                return CreateContactResultDTO(
                    created: false,
                    alreadyExists: false,
                    displayName: displayName,
                    error: isEN
                        ? "Could not create Apple Contact: \(error.localizedDescription)"
                        : "Impossible de créer le contact Apple : \(error.localizedDescription)"
                )
            }
        }.value
    }
}
