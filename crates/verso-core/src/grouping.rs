//! Grouping of look-alike photos and faces, shared by every host.
//!
//! Both functions give the same groups as comparing everything with everything at each step, but
//! stay fast on large libraries, so no host needs to cap how many photos it looks at.

use std::cmp::{Ordering, Reverse};
use std::collections::{BTreeMap, BinaryHeap, HashMap};
use std::sync::atomic::{AtomicUsize, Ordering as AtomicOrdering};

/// Photos linked by perceptual hashes that are close to each other.
#[derive(Debug, PartialEq, Eq)]
pub struct HashGroup {
    /// Positions in the input, in ascending order. Always two or more.
    pub members: Vec<usize>,
    /// Distance between the two closest photos of the group.
    pub min_distance: u32,
}

struct UnionFind(Vec<usize>);

impl UnionFind {
    fn new(count: usize) -> Self {
        Self((0..count).collect())
    }

    fn find(&mut self, mut index: usize) -> usize {
        while self.0[index] != index {
            self.0[index] = self.0[self.0[index]];
            index = self.0[index];
        }
        index
    }

    fn union(&mut self, a: usize, b: usize) {
        let (a, b) = (self.find(a), self.find(b));
        self.0[a.max(b)] = a.min(b);
    }
}

/// Links hashes that differ by at most `max_distance` bits, directly or through other photos.
pub fn group_similar_hashes(hashes: &[u64], max_distance: u32) -> Vec<HashGroup> {
    let mut positions: BTreeMap<u64, Vec<usize>> = BTreeMap::new();
    for (index, &hash) in hashes.iter().enumerate() {
        positions.entry(hash).or_default().push(index);
    }
    let unique: Vec<u64> = positions.keys().copied().collect();
    let mut links = UnionFind::new(unique.len());
    let mut close_pairs: Vec<(usize, u32)> = Vec::new();

    // Two hashes with at most `d` different bits have at least one identical band out of `d + 1`,
    // so only hashes that share a band need to be compared.
    let bands = (max_distance + 1).min(64);
    let mut keyed: Vec<(u64, usize)> = Vec::with_capacity(unique.len());
    for band in 0..bands {
        let (start, end) = (band * 64 / bands, (band + 1) * 64 / bands);
        let mask = (u64::MAX >> (64 - (end - start))) << start;
        keyed.clear();
        keyed.extend(unique.iter().enumerate().map(|(i, h)| (h & mask, i)));
        keyed.sort_unstable();
        for same_band in keyed.chunk_by(|a, b| a.0 == b.0) {
            for (offset, &(_, a)) in same_band.iter().enumerate() {
                for &(_, b) in &same_band[offset + 1..] {
                    let distance = (unique[a] ^ unique[b]).count_ones();
                    if distance <= max_distance {
                        links.union(a, b);
                        close_pairs.push((a, distance));
                    }
                }
            }
        }
    }

    let mut closest: HashMap<usize, u32> = HashMap::new();
    for (index, distance) in close_pairs {
        let best = closest.entry(links.find(index)).or_insert(distance);
        *best = distance.min(*best);
    }
    let mut groups: HashMap<usize, HashGroup> = HashMap::new();
    for (index, copies) in positions.into_values().enumerate() {
        let root = links.find(index);
        let group = groups.entry(root).or_insert_with(|| HashGroup {
            members: Vec::new(),
            min_distance: closest.get(&root).copied().unwrap_or(0),
        });
        if copies.len() > 1 {
            group.min_distance = 0;
        }
        group.members.extend(copies);
    }
    let mut groups: Vec<HashGroup> = groups
        .into_values()
        .filter(|group| group.members.len() > 1)
        .collect();
    for group in &mut groups {
        group.members.sort_unstable();
    }
    groups.sort_unstable_by_key(|group| group.members[0]);
    groups
}

/// Similarity thresholds of [`cluster_faces`].
#[derive(Clone, Copy)]
pub struct FaceThresholds {
    /// Average similarity two groups need to be merged.
    pub average: f32,
    /// Similarity every pair of faces in a group must reach.
    pub minimum: f32,
}

struct Cluster {
    members: Vec<usize>,
    /// Clusters that can still be merged with this one, by ascending id, with the sum of the
    /// similarities between their faces. May name clusters that no longer exist.
    links: Vec<(usize, f32)>,
}

struct Merge {
    average: f32,
    /// First face of each cluster. The lowest pair wins a tie, so results never change between runs.
    first_faces: (usize, usize),
    ids: (usize, usize),
}

impl Ord for Merge {
    fn cmp(&self, other: &Self) -> Ordering {
        self.average
            .total_cmp(&other.average)
            .then_with(|| Reverse(self.first_faces).cmp(&Reverse(other.first_faces)))
    }
}

impl PartialOrd for Merge {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl PartialEq for Merge {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other) == Ordering::Equal
    }
}

impl Eq for Merge {}

/// Groups the faces that look like the same person, most similar first.
///
/// `embeddings` are unit vectors. `photos` names the photo of each face: two faces of one photo are
/// never the same person. Every face is in exactly one group, and groups are ordered by first face.
pub fn cluster_faces<E: AsRef<[f32]> + Sync>(
    embeddings: &[E],
    photos: &[u32],
    thresholds: FaceThresholds,
) -> Vec<Vec<usize>> {
    assert_eq!(embeddings.len(), photos.len());
    let mut clusters: Vec<Option<Cluster>> = similar_faces(embeddings, photos, thresholds.minimum)
        .into_iter()
        .enumerate()
        .map(|(face, links)| {
            Some(Cluster {
                members: vec![face],
                links,
            })
        })
        .collect();

    let merge = |a: (usize, &Cluster), b: (usize, &Cluster), sum: f32| {
        let average = sum / (a.1.members.len() * b.1.members.len()) as f32;
        let (a, b) = if a.1.members[0] < b.1.members[0] {
            (a, b)
        } else {
            (b, a)
        };
        (average >= thresholds.average).then(|| Merge {
            average,
            first_faces: (a.1.members[0], b.1.members[0]),
            ids: (a.0, b.0),
        })
    };

    let mut merges = BinaryHeap::new();
    for (id, cluster) in clusters.iter().enumerate() {
        let Some(cluster) = cluster else { continue };
        for &(other_id, sum) in cluster.links.iter().filter(|link| link.0 > id) {
            if let Some(other) = &clusters[other_id] {
                merges.extend(merge((id, cluster), (other_id, other), sum));
            }
        }
    }

    while let Some(Merge { ids: (a, b), .. }) = merges.pop() {
        if clusters[a].is_none() || clusters[b].is_none() {
            continue;
        }
        let (Some(first), Some(second)) = (clusters[a].take(), clusters[b].take()) else {
            continue;
        };
        let id = clusters.len();
        let mut members = first.members;
        members.extend(second.members);
        // Every pair must be similar, so only clusters linked to both sides stay reachable.
        let mut links = Vec::new();
        let mut others = second.links.iter().peekable();
        for &(other_id, sum) in &first.links {
            while others.next_if(|link| link.0 < other_id).is_some() {}
            if let Some(&(_, other_sum)) = others.next_if(|link| link.0 == other_id) {
                if clusters[other_id].is_some() {
                    links.push((other_id, sum + other_sum));
                }
            }
        }
        let merged = Cluster { members, links };
        for &(other_id, sum) in &merged.links {
            if let Some(other) = &mut clusters[other_id] {
                other.links.push((id, sum));
                merges.extend(merge((id, &merged), (other_id, other), sum));
            }
        }
        clusters.push(Some(merged));
    }

    let mut groups: Vec<Vec<usize>> = clusters
        .into_iter()
        .flatten()
        .map(|cluster| cluster.members)
        .collect();
    groups.sort_unstable_by_key(|members| members[0]);
    groups
}

/// For each face, the faces of other photos with a similarity of at least `minimum`.
fn similar_faces<E: AsRef<[f32]> + Sync>(
    embeddings: &[E],
    photos: &[u32],
    minimum: f32,
) -> Vec<Vec<(usize, f32)>> {
    let compare = |face: usize, other: usize| {
        let are_apart = photos[other] != photos[face];
        are_apart.then(|| similarity(embeddings[face].as_ref(), embeddings[other].as_ref()))
    };
    let following = pairs_above(embeddings.len(), minimum, compare);

    // Each list receives the lower faces first, then the higher ones: it stays sorted.
    let mut links: Vec<Vec<(usize, f32)>> = vec![Vec::new(); embeddings.len()];
    for (face, higher) in following.into_iter().enumerate() {
        for &(other, similarity) in &higher {
            links[other].push((face, similarity));
        }
        links[face].extend(higher);
    }
    links
}

/// Compares everything with everything. For each item, the following ones with a score of at least
/// `minimum`.
pub(crate) fn pairs_above(
    count: usize,
    minimum: f32,
    compare: impl Fn(usize, usize) -> Option<f32> + Sync,
) -> Vec<Vec<(usize, f32)>> {
    let compare = |item: usize| -> Vec<(usize, f32)> {
        (item + 1..count)
            .filter_map(|other| Some((other, compare(item, other)?)))
            .filter(|&(_, score)| score >= minimum)
            .collect()
    };

    // Small folders finish before a thread would even start. Never take every processor.
    let threads = if count < 500 {
        1
    } else {
        std::thread::available_parallelism().map_or(1, |n| (n.get() / 2).clamp(1, 4))
    };
    let next_item = AtomicUsize::new(0);
    let mut following: Vec<Vec<(usize, f32)>> = vec![Vec::new(); count];
    std::thread::scope(|scope| {
        let work = || {
            let mut found = Vec::new();
            loop {
                let item = next_item.fetch_add(1, AtomicOrdering::Relaxed);
                if item >= count {
                    return found;
                }
                found.push((item, compare(item)));
            }
        };
        let helpers: Vec<_> = (1..threads).map(|_| scope.spawn(work)).collect();
        let mut found = work();
        for helper in helpers {
            found.extend(helper.join().expect("a comparison stopped"));
        }
        for (item, links) in found {
            following[item] = links;
        }
    });
    following
}

/// The vector with a length of 1, or nothing when it has no direction.
pub fn l2_normalize(vector: &[f32]) -> Vec<f32> {
    let norm = vector.iter().map(|value| value * value).sum::<f32>().sqrt();
    if norm <= 1e-8 {
        return Vec::new();
    }
    vector.iter().map(|value| value / norm).collect()
}

/// Average direction of vectors of the same size. The others are ignored.
pub fn centroid(vectors: &[&[f32]]) -> Vec<f32> {
    let size = vectors.first().map_or(0, |first| first.len());
    let mut sum = vec![0.0f32; size];
    for vector in vectors.iter().filter(|vector| vector.len() == size) {
        for (total, value) in sum.iter_mut().zip(*vector) {
            *total += value;
        }
    }
    l2_normalize(&sum)
}

/// Cosine similarity of two unit vectors, or -1 when they cannot be compared.
pub fn similarity(a: &[f32], b: &[f32]) -> f32 {
    const LANES: usize = 16;
    if a.is_empty() || a.len() != b.len() {
        return -1.0;
    }
    // Independent sums let the compiler use vector instructions.
    let mut sums = [0.0f32; LANES];
    let (a_chunks, b_chunks) = (a.chunks_exact(LANES), b.chunks_exact(LANES));
    let rest = a_chunks.remainder().iter().zip(b_chunks.remainder());
    let rest: f32 = rest.map(|(x, y)| x * y).sum();
    for (x, y) in a_chunks.zip(b_chunks) {
        for lane in 0..LANES {
            sums[lane] += x[lane] * y[lane];
        }
    }
    sums.iter().sum::<f32>() + rest
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Small deterministic generator, so a failure can be reproduced.
    struct Random(u64);

    impl Random {
        fn next(&mut self) -> u64 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            self.0
        }

        fn unit(&mut self) -> f32 {
            (self.next() % 2_000) as f32 / 1_000.0 - 1.0
        }

        /// `count` faces of `people` persons, with some noise around each person.
        fn faces(&mut self, count: usize, people: usize, dimension: usize) -> Vec<Vec<f32>> {
            let centers: Vec<Vec<f32>> = (0..people)
                .map(|_| (0..dimension).map(|_| self.unit()).collect())
                .collect();
            (0..count)
                .map(|index| {
                    let center = &centers[index % people];
                    let face: Vec<f32> = center.iter().map(|x| x + self.unit() * 0.8).collect();
                    let norm = similarity(&face, &face).sqrt();
                    face.iter().map(|x| x / norm).collect()
                })
                .collect()
        }
    }

    const THRESHOLDS: FaceThresholds = FaceThresholds {
        average: 0.50,
        minimum: 0.40,
    };

    /// The direct method: compares every pair of groups again after each merge.
    fn reference_clusters(faces: &[Vec<f32>], photos: &[u32]) -> Vec<Vec<usize>> {
        let mut clusters: Vec<Vec<usize>> = (0..faces.len()).map(|i| vec![i]).collect();
        loop {
            let mut best: Option<(usize, usize, f32)> = None;
            for a in 0..clusters.len() {
                for b in a + 1..clusters.len() {
                    let pairs = || {
                        clusters[a]
                            .iter()
                            .flat_map(|&x| clusters[b].iter().map(move |&y| (x, y)))
                    };
                    let allowed = pairs().all(|(x, y)| {
                        photos[x] != photos[y]
                            && similarity(&faces[x], &faces[y]) >= THRESHOLDS.minimum
                    });
                    let sum: f32 = pairs().map(|(x, y)| similarity(&faces[x], &faces[y])).sum();
                    let average = sum / pairs().count() as f32;
                    if allowed
                        && average >= THRESHOLDS.average
                        && best.is_none_or(|(_, _, value)| average > value)
                    {
                        best = Some((a, b, average));
                    }
                }
            }
            let Some((a, b, _)) = best else {
                return clusters;
            };
            let moved = clusters.remove(b);
            clusters[a].extend(moved);
        }
    }

    #[test]
    fn clusters_match_the_direct_method() {
        let mut random = Random(0x5eed);
        for round in 0..12 {
            let faces = random.faces(60, 4 + round, 24);
            let photos: Vec<u32> = (0..60).map(|_| (random.next() % 40) as u32).collect();
            assert_eq!(
                cluster_faces(&faces, &photos, THRESHOLDS),
                reference_clusters(&faces, &photos),
                "round {round}"
            );
        }
    }

    #[test]
    fn groups_every_face_of_a_large_folder() {
        // Well above the 1,200 faces that were silently ignored before.
        let faces = Random(7).faces(3_000, 60, 128);
        let photos: Vec<u32> = (0..3_000).collect();
        let clusters = cluster_faces(&faces, &photos, THRESHOLDS);
        assert_eq!(clusters.iter().map(Vec::len).sum::<usize>(), 3_000);
        let people: Vec<_> = clusters.iter().filter(|c| c.len() >= 40).collect();
        assert_eq!(people.len(), 60);
        for members in people {
            assert!(members.iter().all(|face| face % 60 == members[0] % 60));
        }
    }

    #[test]
    fn faces_that_cannot_be_compared_stay_alone() {
        let faces = vec![vec![1.0, 0.0], vec![], vec![1.0], vec![1.0, 0.0]];
        assert_eq!(
            cluster_faces(&faces, &[0, 1, 2, 3], THRESHOLDS),
            [vec![0, 3], vec![1], vec![2]]
        );
        assert!(cluster_faces::<Vec<f32>>(&[], &[], THRESHOLDS).is_empty());
    }

    #[test]
    fn hash_groups_match_the_direct_method() {
        let mut random = Random(42);
        let mut hashes: Vec<u64> = (0..150).map(|_| random.next()).collect();
        for index in 0..150 {
            let mut hash = hashes[index];
            for _ in 0..random.next() % 9 {
                hash ^= 1 << (random.next() % 64);
            }
            hashes.push(hash);
        }
        for max_distance in [0, 1, 5, 10] {
            let mut links = UnionFind::new(hashes.len());
            let distance = |a: usize, b: usize| (hashes[a] ^ hashes[b]).count_ones();
            for a in 0..hashes.len() {
                for b in a + 1..hashes.len() {
                    if distance(a, b) <= max_distance {
                        links.union(a, b);
                    }
                }
            }
            let mut expected: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
            for index in 0..hashes.len() {
                expected.entry(links.find(index)).or_default().push(index);
            }
            let expected: Vec<HashGroup> = expected
                .into_values()
                .filter(|members| members.len() > 1)
                .map(|members| HashGroup {
                    min_distance: members
                        .iter()
                        .flat_map(|&a| members.iter().map(move |&b| (a, b)))
                        .filter(|(a, b)| a < b)
                        .map(|(a, b)| distance(a, b))
                        .min()
                        .unwrap(),
                    members,
                })
                .collect();
            assert!(!expected.is_empty() || max_distance == 0);
            assert_eq!(group_similar_hashes(&hashes, max_distance), expected);
        }
    }
}
