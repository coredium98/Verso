//! What a picture shows, in the words that people type.

use crate::naming::search_key;
use crate::photo_index::ScanInsight;

/// The words that people type, French and English, and the labels that Apple Vision gives to what
/// they mean. Both are without accents.
const CONCEPTS: &[(&[&str], &[&str])] = &[
    (
        &[
            "plage", "mer", "ocean", "sable", "beach", "coast", "seashore", "sea",
        ],
        &[
            "beach", "coast", "ocean", "sand", "seashore", "water", "shore",
        ],
    ),
    (
        &[
            "parasol", "parapluie", "umbrella", "sunshade",
        ],
        &[
            "umbrella", "parasol",
        ],
    ),
    (
        &[
            "glissade", "tobogan", "toboggan", "parc", "aquatique", "piscine", "baignade",
            "maillot", "slide", "waterpark", "pool", "playground", "swim", "swimsuit",
        ],
        &[
            "slide toy", "playground", "park", "swimming pool", "swimsuit", "water park",
            "recreation",
        ],
    ),
    (
        &[
            "mariage", "mariee", "marie", "noces", "eglise", "wedding", "bride", "groom",
            "church",
        ],
        &[
            "wedding", "bride", "groom", "wedding dress", "church", "cathedral", "ceremony",
            "bouquet",
        ],
    ),
    (
        &[
            "gateau", "anniversaire", "fete", "bougie", "chandelle", "cake", "birthday", "party",
            "candle",
        ],
        &[
            "cake", "birthday cake", "candle", "dessert", "party", "celebration", "pastry",
        ],
    ),
    (
        &[
            "chien", "chiot", "dog", "puppy", "canine",
        ],
        &[
            "dog", "puppy", "canine", "mammal", "pet",
        ],
    ),
    (
        &[
            "chat", "chaton", "cat", "kitten", "feline",
        ],
        &[
            "cat", "adult cat", "kitten", "feline",
        ],
    ),
    (
        &[
            "neige", "hiver", "ski", "glace", "tempete", "snow", "winter", "ice",
        ],
        &[
            "snow", "winter", "ski", "skiing", "ice", "sled", "snowman",
        ],
    ),
    (
        &[
            "foret", "bois", "arbre", "chalet", "camping", "montagne", "forest", "tree", "woods",
            "cabin", "mountain",
        ],
        &[
            "forest", "tree", "wood", "woods", "cabin", "cottage", "mountain", "tent", "camping",
            "nature",
        ],
    ),
    (
        &[
            "bateau", "voilier", "canot", "kayak", "lac", "riviere", "boat", "sailboat", "canoe",
            "lake", "river",
        ],
        &[
            "boat", "sailboat", "ship", "canoe", "kayak", "watercraft", "lake", "river", "dock",
        ],
    ),
    (
        &[
            "voiture", "auto", "automobile", "camion", "car", "truck", "vehicle",
        ],
        &[
            "car", "automobile", "vehicle", "truck", "vintage car",
        ],
    ),
    (
        &[
            "velo", "bicyclette", "moto", "bicycle", "bike", "motorcycle",
        ],
        &[
            "bicycle", "bike", "cycling", "motorcycle",
        ],
    ),
    (
        &[
            "avion", "aeroport", "voyage", "airplane", "plane", "airport", "aircraft",
        ],
        &[
            "airplane", "aircraft", "airport", "airliner", "aviation",
        ],
    ),
    (
        &[
            "bebe", "enfant", "enfants", "famille", "baby", "child", "kids", "toddler", "family",
        ],
        &[
            "baby", "child", "toddler", "infant", "people", "family",
        ],
    ),
    (
        &[
            "musee", "art", "statue", "peinture", "tableau", "monument", "museum", "painting",
            "sculpture",
        ],
        &[
            "museum", "art", "painting", "sculpture", "statue", "monument", "architecture",
        ],
    ),
    (
        &[
            "fleur", "fleurs", "jardin", "plante", "flower", "flowers", "garden", "plant",
        ],
        &[
            "flower", "blossom", "garden", "plant", "rose", "bouquet",
        ],
    ),
    (
        &[
            "repas", "souper", "diner", "table", "restaurant", "nourriture", "food", "meal",
            "dinner",
        ],
        &[
            "food", "meal", "table", "restaurant", "dining", "plate", "drink", "wine",
        ],
    ),
    (
        &[
            "soleil", "coucher", "ciel", "nuage", "sunset", "sunrise", "sky",
        ],
        &[
            "sunset", "sunrise", "sky", "blue sky", "dusk", "horizon",
        ],
    ),
];

/// Whether the text or the scene of a scan answers this word, which has no accents.
pub(super) fn shows(insight: &ScanInsight, word: &str) -> bool {
    if word.chars().count() < 2 {
        return false;
    }
    let says =
        |text: &Option<String>| text.as_deref().is_some_and(|text| search_key(text).contains(word));
    if says(&insight.suggested_story_text)
        || says(&insight.suggested_date_iso)
        || says(&insight.suggested_date_raw)
    {
        return true;
    }
    // Whole words: a cathedral is not a cat.
    let scene: Vec<String> =
        insight.scene_tags.iter().map(|tag| format!(" {} ", search_key(&tag.replace('_', " ")))).collect();
    let has = |label: &str| scene.iter().any(|tag| tag.contains(&format!(" {label} ")));
    let begins = scene.iter().any(|tag| tag.contains(&format!(" {word}")));
    // Three letters are enough to begin a word.
    let means = |typed: &str| typed == word || (word.chars().count() >= 3 && typed.starts_with(word));
    begins
        || CONCEPTS.iter().any(|(words, labels)| {
            words.iter().any(|typed| means(typed)) && labels.iter().any(|label| has(label))
        })
}
