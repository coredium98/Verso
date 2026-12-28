import CVersoCore
import Foundation

/// Look-alike photos and faces, grouped by the shared core.
public enum PhotoGrouping {
    public struct HashGroup: Sendable, Equatable {
        /// Positions in the input, in ascending order. Always two or more.
        public let members: [Int]
        /// Distance between the two closest photos of the group.
        public let minDistance: Int
    }

    /// Links hashes that differ by at most `maxDistance` bits, directly or through other photos.
    public static func similarHashes(_ hashes: [UInt64], maxDistance: Int) -> [HashGroup] {
        var labels = [UInt32](repeating: 0, count: hashes.count)
        var distances = labels
        guard verso_group_similar_hashes(hashes, hashes.count, UInt32(maxDistance), &labels, &distances) else {
            return []
        }
        return members(byLabel: labels).map { HashGroup(members: $0, minDistance: Int(distances[$0[0]])) }
    }

    /// Groups the faces that look like the same person. Two faces of one photo are never grouped.
    /// Every face is in exactly one group.
    public static func similarFaces(
        embeddings: [[Float]],
        photoPaths: [String],
        minimumAverage: Float,
        minimumSimilarity: Float
    ) -> [[Int]] {
        precondition(embeddings.count == photoPaths.count)
        let alone = embeddings.indices.map { [$0] }
        let dimension = embeddings.map(\.count).max() ?? 0
        guard dimension > 0 else { return alone }

        var values: [Float] = []
        values.reserveCapacity(embeddings.count * dimension)
        for embedding in embeddings {
            // A vector of another size cannot be compared: zeros are similar to nothing.
            values += embedding.count == dimension ? embedding : [Float](repeating: 0, count: dimension)
        }
        var photoIDs: [String: UInt32] = [:]
        let photos = photoPaths.map { path -> UInt32 in
            if let known = photoIDs[path] { return known }
            let next = UInt32(photoIDs.count)
            photoIDs[path] = next
            return next
        }
        var labels = [UInt32](repeating: 0, count: embeddings.count)
        let grouped = verso_cluster_faces(
            values, dimension, photos, embeddings.count, minimumAverage, minimumSimilarity, &labels
        )
        return grouped ? members(byLabel: labels) : alone
    }

    private static func members(byLabel labels: [UInt32]) -> [[Int]] {
        var groups: [UInt32: [Int]] = [:]
        for (index, label) in labels.enumerated() where label != UInt32.max {
            groups[label, default: []].append(index)
        }
        return groups.values.sorted { $0[0] < $1[0] }
    }
}
