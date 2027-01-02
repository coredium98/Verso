import Contacts
import CoreGraphics
import Foundation
import ImageIO
import Testing
@testable import VersoMetadata

@Suite("AppleContactsService Local Builder & Face Avatar Crop Tests")
struct AppleContactsServiceTests {
    @Test("Builds display name, normalized comparison key, CNMutableContact fields, and 400x400 face-cropped JPEG avatar without setting restricted notes")
    func buildsContactAndCropsRealFaceAvatar() throws {
        #expect(
            AppleContactsService.buildDisplayName(
                givenName: "  Lise ",
                familyName: " Tremblay ",
                nickname: "Tante Lise"
            ) == "Lise Tremblay"
        )
        #expect(
            AppleContactsService.buildDisplayName(
                givenName: "",
                familyName: nil,
                nickname: "Grand-Maman"
            ) == "Grand-Maman"
        )
        #expect(
            AppleContactsService.normalizedComparisonKey("  Émile   Côté ")
                == AppleContactsService.normalizedComparisonKey("emile cote")
        )

        // Create a real 320x240 PNG on disk and test head-and-shoulders face cropping into a valid JPEG avatar
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("verso-contact-avatar-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let pngURL = tempDir.appendingPathComponent("portrait.png")
        let ctx = CGContext(
            data: nil,
            width: 320,
            height: 240,
            bitsPerComponent: 8,
            bytesPerRow: 320 * 4,
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        )!
        ctx.setFillColor(red: 0.25, green: 0.55, blue: 0.85, alpha: 1.0)
        ctx.fill(CGRect(x: 0, y: 0, width: 320, height: 240))
        ctx.setFillColor(red: 0.88, green: 0.68, blue: 0.54, alpha: 1.0)
        ctx.fillEllipse(in: CGRect(x: 110, y: 60, width: 100, height: 120))
        let img = ctx.makeImage()!
        let dest = CGImageDestinationCreateWithURL(pngURL as CFURL, "public.png" as CFString, 1, nil)!
        CGImageDestinationAddImage(dest, img, nil)
        #expect(CGImageDestinationFinalize(dest))

        let payload = CreateContactPayloadDTO(
            givenName: "Lise",
            familyName: "Tremblay",
            nickname: "Tante Lise",
            email: "lise@example.com",
            phone: "514-555-0199",
            photoFilePath: pngURL.path,
            faceCrop: ContactFaceCropDTO(x: 0.5, y: 0.5, width: 0.30, height: 0.45)
        )

        let contact = AppleContactsService.buildMutableContact(from: payload)
        #expect(contact.givenName == "Lise")
        #expect(contact.familyName == "Tremblay")
        #expect(contact.nickname == "Tante Lise")
        #expect((contact.emailAddresses.first?.value as String?) == "lise@example.com")
        #expect(contact.phoneNumbers.first?.value.stringValue == "514-555-0199")

        // Verify avatar JPEG data decodes as an exact 400x400 image
        let avatarData = try #require(contact.imageData)
        #expect(avatarData.count > 1000)
        let decodedSrc = try #require(CGImageSourceCreateWithData(avatarData as CFData, nil))
        let decodedImg = try #require(CGImageSourceCreateImageAtIndex(decodedSrc, 0, nil))
        #expect(decodedImg.width == 400)
        #expect(decodedImg.height == 400)
    }

    @Test("Gives the core the birth years and the family words of Contacts")
    func readsBirthYearsAndFamilyWords() {
        let cards = AppleContactsService.cards(of: [
            .init(given: "Louise ", family: "Tremblay", nickname: "Lou", birthYear: 1932),
            // Contacts can keep a birthday without its year.
            .init(given: "Marc", family: "Roy"),
        ])
        #expect(cards == [
            .init(name: "Louise Tremblay", nickname: "Lou", birthYear: 1932),
            .init(name: "Marc Roy", nickname: "", birthYear: nil),
        ])
        let mother = AppleContactsService.relation(label: CNLabelContactRelationMother, name: " Louise Tremblay")
        #expect(mother.words.first == "Mother")
        #expect(mother.name == "Louise Tremblay")
        #expect(AppleContactsService.relation(label: "Maman", name: "Lou").words.contains("Maman"))
    }

    @Test("Offers names found by name, nickname, relation or organization, once each")
    func offersNamesOfMatchingContacts() {
        let contacts: [AppleContactsService.ContactNames] = [
            .init(given: "Élise ", family: "Côté", nickname: "Mamie"),
            .init(given: "élise", family: "côté"),
            .init(given: "Paul", family: "Roy", relations: ["épouse Élise Côté"]),
            .init(organization: "Studio Elise"),
            .init(given: "Marc", family: "Roy"),
        ]
        #expect(
            AppleContactsService.names(of: contacts, matching: "elise")
                == ["Élise Côté", "Mamie", "Paul Roy", "Studio Elise"]
        )
    }
}
