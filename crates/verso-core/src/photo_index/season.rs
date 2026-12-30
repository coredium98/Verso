//! Signs of a time of the year that are clear in a photo. Without one, Verso says nothing.
//!
//! A sign never changes the years of an estimate. `research/6-date-from-the-event` tells how often
//! each one is right, and why snow, a beach, a costume or a plain pumpkin is not here.

use super::PhotoScan;
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SeasonSign {
    Christmas,
    Halloween,
}

/// The labels that Apple Vision gives to each sign. The shared code of Windows gives none of them.
const LABELS: [(SeasonSign, &[&str]); 2] = [
    (SeasonSign::Christmas, &["christmas_tree", "christmas_decoration", "santa_claus"]),
    (SeasonSign::Halloween, &["jack_o_lantern"]),
];

pub(super) fn season_signs(scan: &PhotoScan) -> Vec<SeasonSign> {
    let is_seen = |labels: &[&str]| scan.scene_tags.iter().any(|tag| labels.contains(&tag.as_str()));
    LABELS.into_iter().filter_map(|(sign, labels)| is_seen(labels).then_some(sign)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_clear_sign_counts() {
        let signs = |tags: &[&str]| {
            let scene_tags = tags.iter().map(|tag| tag.to_string()).collect();
            season_signs(&PhotoScan { scene_tags, ..Default::default() })
        };
        assert_eq!(signs(&["snow", "winter", "beach", "pumpkin", "costume"]), []);
        assert_eq!(signs(&["santa_claus", "christmas_tree"]), [SeasonSign::Christmas]);
        assert_eq!(signs(&["jack_o_lantern", "pumpkin"]), [SeasonSign::Halloween]);
    }
}
