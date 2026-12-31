import Foundation

/// One version of a photo file. Its analysis is valid as long as it does not change.
public struct PhotoStamp: Encodable, Sendable {
    let path: String
    let fileSize: Int64
    let modifiedMs: Int64

    public init(_ photo: MediaMetadataSummary) {
        path = photo.filePath
        fileSize = photo.fileSizeBytes
        modifiedMs = photo.modifiedAtUnixMs
    }
}

/// What one photo shows. The vectors are 32-bit little-endian numbers.
public struct PhotoScan: Encodable, Sendable {
    let dhash: UInt64?
    let rotationDeg: Int
    let ocrDateIso: String?
    let ocrDateRaw: String?
    let ocrText: String?
    let sceneTags: [String]
    let sharpness: Double
    let colorCast: String
    let featurePrint: Data
}

public struct DetectedFace: Encodable, Sendable {
    /// Center and size of the face, from 0 to 1, from the top left corner.
    let x: Double
    let y: Double
    let width: Double
    let height: Double
    let embedding: Data
}

public struct PhotoAnalysis: Encodable, Sendable {
    let photo: PhotoStamp
    let scan: PhotoScan
    let faces: [DetectedFace]
}

/// What helps to recognize where a photo was taken. See `SettingReading` in the shared core.
struct SettingReading: Encodable, Sendable {
    let whole: Data
    let parts: Data
    /// Red, green and blue, in a square of 128 pixels.
    let picture: Data
    /// 255 where someone is, in a square of 64 pixels.
    let people: Data
}

extension Data {
    init(vector: [Float]) {
        self = vector.withUnsafeBufferPointer { Data(buffer: $0) }
    }
}

/// Photo index of the shared core. It stores the analyses and finds people, copies and look-alikes.
extension SharedCore {
    /// Paths of the photos that are new, changed or analyzed with another face model.
    public func outdatedPhotos(_ photos: [PhotoStamp], model: String) throws -> [String] {
        struct Request: Encodable {
            let model: String
            let photos: [PhotoStamp]
        }
        return try call("outdatedPhotos", Request(model: model, photos: photos))
    }

    public func saveAnalyses(_ analyses: [PhotoAnalysis], model: String) throws {
        struct Request: Encodable {
            let model: String
            let analyses: [PhotoAnalysis]
        }
        let _: Int? = try call("saveAnalyses", Request(model: model, analyses: analyses))
    }

    /// Analyzed photos whose paper and clothes were never looked at.
    public func photosWithoutLook(_ paths: [String]) throws -> [String] {
        try call("photosWithoutLook", paths)
    }

    /// Looks at the paper of an analyzed photo and at what the people wear.
    public func studyLook(of path: String) throws {
        let _: Int? = try call("studyLook", path)
    }

    /// Analyzed photos whose setting was never read.
    public func photosWithoutSetting(_ paths: [String]) throws -> [String] {
        try call("photosWithoutSetting", paths)
    }

    /// Analyzed photos that can still hold a printed date which an earlier version did not read.
    public func photosWithoutText(_ paths: [String]) throws -> [String] {
        try call("photosWithoutText", paths)
    }

    func saveTextLines(_ lines: [String], of path: String) throws {
        struct Request: Encodable {
            let path: String
            let lines: [String]
        }
        let _: Int? = try call("saveTextLines", Request(path: path, lines: lines))
    }

    /// `nil` when the photo cannot be read: it is not tried again.
    func saveSetting(_ reading: SettingReading?, of path: String) throws {
        struct Request: Encodable {
            let path: String
            let reading: SettingReading?
        }
        let _: Int? = try call("saveSetting", Request(path: path, reading: reading))
    }

    /// Forgets the photos that are no longer in `folder`. `existing` lists all of its photos.
    public func forgetMissingPhotos(in folder: String, existing: [String]) throws {
        struct Request: Encodable {
            let folder: String
            let existing: [String]
        }
        let _: Int? = try call("forgetMissingPhotos", Request(folder: folder, existing: existing))
    }

    /// People on `photos`. The names already given in `gallery` are recognized too.
    public func analyzePeople(
        in photos: [MediaMetadataSummary],
        gallery: [MediaMetadataSummary],
        model: String
    ) throws -> CoreJSON {
        struct Request: Encodable {
            let model: String
            let photos: [MediaMetadataSummary]
            let gallery: [MediaMetadataSummary]
        }
        return try callJSON("analyzePeople", Request(model: model, photos: photos, gallery: gallery))
    }

    public func analyzeScans(_ photos: [MediaMetadataSummary]) throws -> CoreJSON {
        try callJSON("analyzeScans", photos)
    }

    public func findSimilarPhotos(
        to anchor: String,
        in photos: [MediaMetadataSummary],
        maxResults: Int,
        minSimilarityPct: Int
    ) throws -> CoreJSON {
        struct Request: Encodable {
            let anchor: String
            let photos: [MediaMetadataSummary]
            let maxResults: Int
            let minSimilarityPct: Int
        }
        let request = Request(
            anchor: anchor,
            photos: photos,
            maxResults: max(0, maxResults),
            minSimilarityPct: minSimilarityPct
        )
        return try callJSON("findSimilarPhotos", request)
    }

    /// Never shows these suggestions again. Returns how many were not refused before.
    public func dismissSuggestions(_ keys: [String]) throws -> Int {
        try call("dismissSuggestions", keys)
    }

    public func indexStats(model: String) throws -> CoreJSON {
        try callJSON("indexStats", model)
    }

    /// Deletes every analysis and every refused suggestion.
    public func clearIndex() throws {
        let _: Int? = try call("clearIndex", Int?.none)
    }
}
