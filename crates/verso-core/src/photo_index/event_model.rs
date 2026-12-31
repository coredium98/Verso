//! Tells which photos of a folder come from the same event, when the folder kept its order but
//! the photos have no date.
//!
//! The weights were learned on other people, and checked once on photographers they never saw. Each
//! model that reads the photos has its own: see `research/5-same-event-paper` for Apple Vision, and
//! `research/7-open-models` for SigLIP 2.

use super::setting::{Setting, SettingModel, COLORS_SIZE, PARTS};
use crate::parallel;
use std::sync::OnceLock;

/// Size of the vectors that the weights were learned with.
pub(super) const VECTOR_SIZE: usize = 768;
/// The model never saw longer folders, so these are read in several times.
const LONGEST: usize = 300;
/// A long folder is cut where two neighbors look the least alike, close to equal parts.
const CUT_AROUND: usize = 25;
const THREADS: usize = 4;
const CLUES: usize = 9;
const PRODUCTS: usize = CLUES * (CLUES + 1) / 2;

pub(super) struct Photo<'a> {
    pub setting: &'a Setting,
    pub is_monochrome: bool,
}

impl Photo<'_> {
    pub fn is_readable(&self) -> bool {
        self.setting.whole.len() == VECTOR_SIZE
            && self.setting.parts.len() == PARTS * VECTOR_SIZE
            && self.setting.colors.len() == COLORS_SIZE
    }
}

struct Weights {
    /// Average score of a group. With less, too many photos of other events come in.
    whole_group: f32,
    constant: f32,
    clues: [f32; CLUES],
    products: [f32; PRODUCTS],
    /// Directions that change inside one event count less. One row for each number of a vector.
    projection: Vec<f32>,
}

impl Weights {
    fn of(model: SettingModel) -> &'static Self {
        static VISION: OnceLock<Weights> = OnceLock::new();
        static SIGLIP2: OnceLock<Weights> = OnceLock::new();
        match model {
            SettingModel::Vision => VISION
                .get_or_init(|| Self::read(include_bytes!("../../models/same-event.bin"), 0.86)),
            SettingModel::Siglip2 => SIGLIP2.get_or_init(|| {
                Self::read(include_bytes!("../../models/same-event-siglip2.bin"), 0.92)
            }),
        }
    }

    fn read(file: &[u8], whole_group: f32) -> Self {
        let (numbers, projection) = file.split_at((2 + CLUES + PRODUCTS) * 4);
        let number = |at: usize| f32::from_le_bytes(numbers.as_chunks().0[at]);
        let step = number(0);
        let rows = projection.as_chunks().0.iter();
        Self {
            whole_group,
            constant: number(1),
            clues: std::array::from_fn(|clue| number(2 + clue)),
            products: std::array::from_fn(|product| number(2 + CLUES + product)),
            projection: rows.map(|&value| f32::from(i16::from_le_bytes(value)) * step).collect(),
        }
    }

    fn score(&self, clues: [f32; CLUES]) -> f32 {
        let mut sum = self.constant;
        let mut products = self.products.iter();
        for (first, (clue, weight)) in clues.iter().zip(&self.clues).enumerate() {
            sum += clue * weight;
            for (other, weight) in clues[first..].iter().zip(&mut products) {
                sum += clue * other * weight;
            }
        }
        1.0 / (1.0 + (-sum).exp())
    }
}

/// One number for each two photos, the same both ways.
struct Table {
    count: usize,
    values: Vec<f32>,
}

impl Table {
    fn of(count: usize, value: impl Fn(usize, usize) -> f32 + Sync) -> Self {
        let rows: Vec<usize> = (0..count).collect();
        let rows = parallel::map(&rows, THREADS, |&a| (0..=a).map(|b| value(a, b)).collect::<Vec<f32>>());
        let mut table = Self { count, values: vec![0.0; count * count] };
        for (a, row) in rows.into_iter().enumerate() {
            for (b, value) in row.into_iter().enumerate() {
                table.set(a, b, value);
            }
        }
        table
    }

    /// How much the vectors point the same way.
    fn alike(vectors: &[Vec<f32>]) -> Self {
        Self::of(vectors.len(), |a, b| dot(&vectors[a], &vectors[b]))
    }

    fn get(&self, a: usize, b: usize) -> f32 {
        self.values[a * self.count + b]
    }

    fn set(&mut self, a: usize, b: usize, value: f32) {
        self.values[a * self.count + b] = value;
        self.values[b * self.count + a] = value;
    }

    fn pairs(&self) -> impl Iterator<Item = (usize, usize)> + use<> {
        let count = self.count;
        (0..count).flat_map(move |a| (a + 1..count).map(move |b| (a, b)))
    }

    /// Mean of all the pairs, and how far they usually are from it.
    fn usual(&self) -> (f32, f32) {
        let values = || self.pairs().map(|(a, b)| f64::from(self.get(a, b)));
        let count = values().count().max(1) as f64;
        let mean = values().sum::<f64>() / count;
        let spread = (values().map(|value| (value - mean).powi(2)).sum::<f64>() / count).sqrt();
        (mean as f32, spread.max(1e-9) as f32)
    }
}

fn dot(a: &[f32], b: &[f32]) -> f32 {
    // Eight sums at once: the processor adds them together.
    let (a_parts, a_rest) = a.as_chunks::<8>();
    let (b_parts, b_rest) = b.as_chunks::<8>();
    let mut sums = [0.0f32; 8];
    for (a, b) in a_parts.iter().zip(b_parts) {
        for lane in 0..8 {
            sums[lane] += a[lane] * b[lane];
        }
    }
    sums.iter().sum::<f32>() + a_rest.iter().zip(b_rest).map(|(a, b)| a * b).sum::<f32>()
}

fn to_unit(vector: &mut [f32]) {
    let length = dot(vector, vector).sqrt().max(1e-9);
    vector.iter_mut().for_each(|value| *value /= length);
}

fn units(photos: &[Photo]) -> Vec<Vec<f32>> {
    let mut vectors: Vec<Vec<f32>> = photos.iter().map(|photo| photo.setting.whole.clone()).collect();
    // The vectors of Vision already have this length.
    if photos.iter().any(|photo| photo.setting.model != SettingModel::Vision) {
        vectors.iter_mut().for_each(|vector| to_unit(vector));
    }
    vectors
}

fn without_mean(vectors: &[Vec<f32>]) -> Vec<Vec<f32>> {
    let size = vectors.first().map_or(0, Vec::len);
    let mut mean = vec![0.0f64; size];
    for vector in vectors {
        mean.iter_mut().zip(vector).for_each(|(sum, value)| *sum += f64::from(*value));
    }
    let mean: Vec<f32> = mean.iter().map(|sum| (sum / vectors.len() as f64) as f32).collect();
    let centered = |vector: &Vec<f32>| vector.iter().zip(&mean).map(|(v, m)| v - m).collect();
    vectors.iter().map(centered).collect()
}

/// What makes each photo different from the others of the folder.
fn own(vectors: &[Vec<f32>]) -> Vec<Vec<f32>> {
    let mut vectors = without_mean(vectors);
    vectors.iter_mut().for_each(|vector| to_unit(vector));
    vectors
}

/// 0 when the neighbors do not look more alike than any two photos. The folder was mixed, or it
/// shows a single event.
fn order_of(alike: &Table) -> f32 {
    let steps = alike.count - 1;
    let (mean, spread) = alike.usual();
    let step = (0..steps).map(|photo| alike.get(photo, photo + 1)).sum::<f32>() / steps as f32;
    ((step - mean) / spread - 2.0 / (alike.count as f32).sqrt()).clamp(0.0, 1.0)
}

/// The least alike neighbors that stand between two photos, against what is usual.
fn breaks_of(alike: &Table) -> Table {
    let (mean, spread) = alike.usual();
    let mut breaks = Table { count: alike.count, values: vec![0.0; alike.values.len()] };
    for a in 0..alike.count {
        let mut lowest = f32::INFINITY;
        for b in a + 1..alike.count {
            lowest = lowest.min((alike.get(b - 1, b) - mean) / spread);
            breaks.set(a, b, lowest);
        }
    }
    breaks
}

/// The best match of the details of two photos, and how well all of them match.
fn compare_details(photos: &[Photo]) -> (Table, Table) {
    let mut details: Vec<Vec<f32>> = photos
        .iter()
        .flat_map(|photo| {
            let step = photo.setting.step;
            photo.setting.parts.chunks(VECTOR_SIZE).map(move |part| {
                part.iter().map(|&value| f32::from(value) * step).collect()
            })
        })
        .collect();
    details = own(&details);
    let of = |photo: usize| &details[photo * PARTS..(photo + 1) * PARTS];
    let compare = |a: usize, b: usize| {
        let (mut from_a, mut from_b) = ([f32::MIN; PARTS], [f32::MIN; PARTS]);
        for (one, best_one) in of(a).iter().zip(&mut from_a) {
            for (other, best_other) in of(b).iter().zip(&mut from_b) {
                let score = dot(one, other);
                *best_one = best_one.max(score);
                *best_other = best_other.max(score);
            }
        }
        let best = from_a.iter().copied().fold(f32::MIN, f32::max);
        let all = from_a.iter().chain(&from_b).sum::<f32>() / (2 * PARTS) as f32;
        (best, all)
    };
    let rows: Vec<usize> = (0..photos.len()).collect();
    let rows = parallel::map(&rows, THREADS, |&a| (0..=a).map(|b| compare(a, b)).collect::<Vec<_>>());
    let table = |pick: fn((f32, f32)) -> f32| {
        Table::of(photos.len(), |a, b| pick(rows[a.max(b)][a.min(b)]))
    };
    (table(|(best, _)| best), table(|(_, all)| all))
}

/// Colors say nothing when one of the two photos is black and white: such a pair receives the
/// value in the middle of the others.
fn forget_missing_colors(colors: &mut Table, photos: &[Photo]) {
    let is_grey = |(a, b): (usize, usize)| photos[a].is_monochrome || photos[b].is_monochrome;
    let mut known: Vec<f32> =
        colors.pairs().filter(|&pair| !is_grey(pair)).map(|(a, b)| colors.get(a, b)).collect();
    if known.is_empty() {
        known = colors.pairs().map(|(a, b)| colors.get(a, b)).collect();
    }
    known.sort_unstable_by(f32::total_cmp);
    let half = known.len() / 2;
    let middle = match known.len() {
        0 => return,
        count if count.is_multiple_of(2) => (known[half - 1] + known[half]) / 2.0,
        _ => known[half],
    };
    for (a, b) in colors.pairs().filter(|&pair| is_grey(pair)) {
        colors.set(a, b, middle);
    }
}

/// How sure the model is that two photos come from one event. `None` when the folder does not
/// look in order.
fn scores(photos: &[Photo], weights: &Weights) -> Option<Table> {
    let prints = units(photos);
    let alike = Table::alike(&prints);
    let order = order_of(&alike);
    if order == 0.0 {
        return None;
    }
    let project = |print: &Vec<f32>| {
        let mut turned = vec![0.0f32; VECTOR_SIZE];
        for (value, row) in print.iter().zip(weights.projection.chunks(VECTOR_SIZE)) {
            turned.iter_mut().zip(row).for_each(|(sum, weight)| *sum += value * weight);
        }
        to_unit(&mut turned);
        turned
    };
    let turned = Table::alike(&parallel::map(&without_mean(&prints), THREADS, project));
    let as_read: Vec<Vec<f32>> = photos.iter().map(|photo| photo.setting.whole.clone()).collect();
    let own_print = Table::alike(&own(&as_read));
    let colors: Vec<Vec<f32>> = photos.iter().map(|photo| photo.setting.colors.clone()).collect();
    let mut own_colors = Table::alike(&own(&colors));
    let mut colors = Table::alike(&colors);
    forget_missing_colors(&mut colors, photos);
    forget_missing_colors(&mut own_colors, photos);
    let (best_detail, details) = compare_details(photos);
    let breaks = breaks_of(&alike);
    Some(Table::of(photos.len(), |a, b| {
        let near = (-(a.abs_diff(b).saturating_sub(1) as f32) / 4.0).exp();
        weights.score([
            alike.get(a, b),
            own_print.get(a, b),
            colors.get(a, b),
            own_colors.get(a, b),
            best_detail.get(a, b),
            details.get(a, b),
            turned.get(a, b),
            near * order,
            breaks.get(a, b) * order,
        ])
    }))
}

/// Joins the two groups with the best average score, until none reaches `whole_group`. `agree` tells
/// whether two groups can be from one event: their dates can exclude it.
fn join(
    mut scores: Table,
    whole_group: f32,
    agree: &dyn Fn(&[usize], &[usize]) -> bool,
) -> Vec<Vec<usize>> {
    let mut groups: Vec<Vec<usize>> = (0..scores.count).map(|photo| vec![photo]).collect();
    loop {
        let is_open = |&(a, b): &(usize, usize)| !groups[a].is_empty() && !groups[b].is_empty();
        let best = scores
            .pairs()
            .filter(is_open)
            .map(|(a, b)| (a, b, scores.get(a, b)))
            .filter(|(_, _, score)| *score >= whole_group)
            .reduce(|best, other| if other.2 > best.2 { other } else { best });
        let Some((a, b, _)) = best else {
            return groups.into_iter().filter(|group| !group.is_empty()).collect();
        };
        if !agree(&groups[a], &groups[b]) {
            scores.set(a, b, f32::MIN);
            continue;
        }
        let (size_a, size_b) = (groups[a].len() as f32, groups[b].len() as f32);
        for other in (0..scores.count).filter(|&other| other != a && other != b) {
            // Two groups that exclude each other stay apart whatever joins them.
            let (to_a, to_b) = (scores.get(a, other), scores.get(b, other));
            let mean = (to_a * size_a + to_b * size_b) / (size_a + size_b);
            scores.set(a, other, if to_a.min(to_b) == f32::MIN { f32::MIN } else { mean });
        }
        let moved = std::mem::take(&mut groups[b]);
        groups[a].extend(moved);
    }
}

/// Cuts a long folder in parts of a length that the model knows.
fn parts_of(photos: &[Photo]) -> Vec<std::ops::Range<usize>> {
    let count = if photos.len() > LONGEST {
        photos.len().div_ceil(LONGEST - 2 * CUT_AROUND)
    } else {
        1
    };
    let prints = units(if count > 1 { photos } else { &[] });
    let alike = |at: usize| dot(&prints[at - 1], &prints[at]);
    let cut = |part: usize| {
        let around = photos.len() * part / count;
        let places = around - CUT_AROUND..=around + CUT_AROUND;
        places.min_by(|&a, &b| alike(a).total_cmp(&alike(b))).unwrap_or(around)
    };
    let mut cuts = vec![0];
    cuts.extend((1..count).map(cut));
    cuts.push(photos.len());
    cuts.windows(2).map(|ends| ends[0]..ends[1]).collect()
}

/// Groups of places in `photos`, which follow the order of their folder and were all read by the
/// same model. `None` when the order does not help: then nothing is proposed.
pub(super) fn group(
    photos: &[Photo],
    agree: &dyn Fn(&[usize], &[usize]) -> bool,
) -> Option<Vec<Vec<usize>>> {
    let weights = Weights::of(photos.first()?.setting.model);
    let mut found = None;
    for part in parts_of(photos) {
        let first = part.start;
        let place = |group: &[usize]| group.iter().map(|&photo| photo + first).collect::<Vec<_>>();
        if part.len() < 2 {
            continue;
        }
        let Some(scores) = scores(&photos[part], weights) else { continue };
        let groups = join(scores, weights.whole_group, &|a, b| agree(&place(a), &place(b)));
        found.get_or_insert_with(Vec::new).extend(groups.iter().map(|group| {
            let mut group = place(group);
            group.sort_unstable();
            group
        }));
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Always the same noise around the place of an event.
    fn setting(event: usize, photo: usize) -> Setting {
        let noise = |seed: usize| {
            let mut state = seed as u64 + 1;
            std::iter::repeat_with(move || {
                state = state.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
                (state >> 40) as f32 / (1u64 << 24) as f32 - 0.5
            })
        };
        let near = |size: usize| -> Vec<f32> {
            noise(event * 7919).zip(noise(1_000_003 + photo)).take(size).map(|(a, b)| a + b * 0.4).collect()
        };
        let mut whole = near(VECTOR_SIZE);
        to_unit(&mut whole);
        let mut colors: Vec<f32> = near(COLORS_SIZE).iter().map(|share| share.abs()).collect();
        to_unit(&mut colors);
        let parts = near(PARTS * VECTOR_SIZE).iter().map(|value| (value * 180.0) as i8).collect();
        Setting { model: SettingModel::Vision, whole, step: 1.0 / 180.0, parts, colors }
    }

    #[test]
    fn a_long_folder_is_cut_between_two_events() {
        // Events of seven photos.
        let settings: Vec<Setting> = (0..320).map(|photo| setting(photo / 7, photo)).collect();
        let photos: Vec<Photo> =
            settings.iter().map(|setting| Photo { setting, is_monochrome: false }).collect();
        let parts = parts_of(&photos);
        assert_eq!((parts[0].start, parts.last().unwrap().end), (0, 320));
        assert!(parts.windows(2).all(|two| two[0].end == two[1].start && two[0].end % 7 == 0));
        assert!(parts.iter().all(|part| part.len() <= LONGEST));

        let groups = group(&photos, &|_, _| true).unwrap();
        assert_eq!(groups.iter().map(Vec::len).sum::<usize>(), 320);
        assert!(groups.iter().all(|group| group.iter().all(|photo| photo / 7 == group[0] / 7)));
    }

    #[test]
    fn colors_that_are_missing_do_not_count_for_or_against() {
        let settings: Vec<Setting> = (0..4).map(|photo| setting(photo, photo)).collect();
        let photos: Vec<Photo> = settings
            .iter()
            .enumerate()
            .map(|(place, setting)| Photo { setting, is_monochrome: place == 3 })
            .collect();
        let mut colors = Table::of(4, |a, b| if a == b { 1.0 } else { (a + b) as f32 });
        forget_missing_colors(&mut colors, &photos);
        assert_eq!([colors.get(0, 3), colors.get(3, 1), colors.get(2, 3)], [2.0; 3]);
        assert_eq!(colors.get(1, 2), 3.0);
    }
}
