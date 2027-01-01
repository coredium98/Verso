//! A caption made of what Verso knows: the scene, the event, the people, the place and the date.

use super::clues::{date_in, event_title};
use crate::calendar::{day_label, is_day, parts_of};
use crate::metadata::MediaMetadataDTO;
use crate::naming::{search_key, split_extension};

/// With fewer, a caption only repeats what is already shown.
const FEWEST_FACTS: usize = 2;
const SHORTEST: usize = 8;

struct Scene {
    tags: &'static [&'static str],
    phrases: [&'static str; 2],
}

/// The most precise scenes come first.
const SCENES: [Scene; 17] = [
    Scene { tags: &["wedding", "bride", "groom", "wedding_dress"], phrases: ["Mariage", "Wedding"] },
    Scene { tags: &["christmas_tree", "christmas"], phrases: ["Fête de Noël", "Christmas celebration"] },
    Scene { tags: &["birthday_cake", "cake", "candle"], phrases: ["Fête d'anniversaire", "Birthday celebration"] },
    Scene { tags: &["water_park", "slide_toy"], phrases: ["Au parc aquatique", "At the water park"] },
    Scene { tags: &["swimming_pool"], phrases: ["À la piscine", "At the swimming pool"] },
    Scene { tags: &["beach", "seashore", "coast", "sand"], phrases: ["À la plage", "At the beach"] },
    Scene { tags: &["snow", "ski", "skiing", "sled", "snowman"], phrases: ["Dans la neige", "In the snow"] },
    Scene { tags: &["boat", "sailboat", "canoe", "kayak", "lake", "dock"], phrases: ["Au bord de l'eau", "By the water"] },
    Scene { tags: &["mountain", "cabin", "cottage", "camping", "tent"], phrases: ["En nature", "Outdoors in nature"] },
    Scene { tags: &["forest", "woods", "tree"], phrases: ["En forêt", "In the forest"] },
    Scene { tags: &["museum", "painting", "sculpture", "statue", "monument"], phrases: ["Visite culturelle", "Museum visit"] },
    Scene { tags: &["vintage_car", "car", "automobile"], phrases: ["Avec la voiture", "With the car"] },
    Scene { tags: &["food", "meal", "dining", "restaurant", "table"], phrases: ["Repas en famille", "Family meal"] },
    Scene { tags: &["flower", "blossom", "garden", "bouquet"], phrases: ["Au jardin", "In the garden"] },
    Scene { tags: &["dog", "puppy"], phrases: ["Avec le chien", "With the dog"] },
    Scene { tags: &["cat", "kitten"], phrases: ["Avec le chat", "With the cat"] },
    Scene { tags: &["sunset", "sunrise"], phrases: ["Au coucher du soleil", "At sunset"] },
];

fn scene_phrase(tags: &[String], is_english: bool) -> Option<&'static str> {
    let has = |scene: &Scene| tags.iter().any(|tag| scene.tags.contains(&tag.trim().to_lowercase().as_str()));
    SCENES.iter().find(|scene| has(scene)).map(|scene| scene.phrases[usize::from(is_english)])
}

/// `avec Rose, Paul et Léo`. After three people, only two are named.
fn with_people(names: &[String], is_english: bool) -> Option<String> {
    let (with, and) = if is_english { ("with", "and") } else { ("avec", "et") };
    Some(match names {
        [] => return None,
        [only] => format!("{with} {only}"),
        [first, second] => format!("{with} {first} {and} {second}"),
        [first, second, third] => format!("{with} {first}, {second} {and} {third}"),
        [first, second, others @ ..] => {
            let word = if is_english { "others" } else { "autres" };
            format!("{with} {first}, {second} {and} {} {word}", others.len())
        }
    })
}

/// The day of the photo, or else the date that its name or its folder tells.
fn date_text(photo: &MediaMetadataDTO, language: &str) -> Option<String> {
    let written = photo.capture_date_raw.as_deref().and_then(parts_of);
    if let Some((year, month, day)) = written.filter(|(year, month, day)| is_day(*year, *month, *day)) {
        return Some(day_label(year, month, day, language));
    }
    let folder = photo.relative_folder.rsplit('/').next().unwrap_or_default();
    let found = date_in(split_extension(&photo.filename).0, true, language).or_else(|| date_in(folder, false, language));
    found.map(|found| found.date.display_label)
}

fn lowercase_first(text: &str) -> String {
    let mut letters = text.chars();
    letters.next().map_or_else(String::new, |first| first.to_lowercase().chain(letters).collect())
}

/// A caption and how sure it is, out of 100. `None` when the photo says too little.
pub(super) fn compose(photo: &MediaMetadataDTO, scene_tags: &[String], language: &str) -> Option<(String, u32)> {
    let is_english = language == "en";
    let scene = scene_phrase(scene_tags, is_english);
    let event = event_title(&photo.filename, &photo.relative_folder);
    let people = with_people(&photo.everyone(), is_english);
    let filled = |text: &Option<String>| text.as_deref().map(str::trim).filter(|text| !text.is_empty()).map(str::to_string);
    let place = filled(&photo.sublocation).or_else(|| filled(&photo.city));
    let date = date_text(photo, language);

    let facts = [scene.is_some(), event.is_some(), people.is_some(), place.is_some(), date.is_some()];
    let facts = facts.into_iter().filter(|is_known| *is_known).count();
    if facts < FEWEST_FACTS {
        return None;
    }

    let says = |text: &str, other: &str| search_key(text).contains(&search_key(other));
    let lead = match (scene, event) {
        (Some(scene), Some(event)) if says(&event, scene) || says(scene, &event) => Some(event),
        (Some(scene), Some(event)) => Some(format!("{event}, {}", lowercase_first(scene))),
        (Some(scene), None) => Some(scene.to_string()),
        (None, event) => event,
    };
    let lead = match (lead, people) {
        (Some(lead), Some(people)) if !says(&lead, &people) => format!("{lead} {people}"),
        (Some(lead), _) => lead,
        (None, Some(people)) => format!("{} {people}", if is_english { "Family moment" } else { "Souvenir" }),
        // A place and a date alone are already shown beside the photo.
        (None, None) => return None,
    };
    // Neither the place nor the date is repeated when the event already says it.
    let details = [place, date].into_iter().flatten().filter(|detail| !says(&lead, detail));
    let caption = [lead.clone()].into_iter().chain(details).collect::<Vec<_>>().join(", ");
    let caption = caption.split_whitespace().collect::<Vec<_>>().join(" ");
    (caption.chars().count() >= SHORTEST).then(|| (caption, (72 + facts as u32 * 4).min(90)))
}
