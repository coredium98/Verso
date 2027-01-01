//! Towns that Verso knows without asking anyone.

use crate::naming::{natural_key, search_key};
use crate::places::{PlaceSource, PlaceSuggestionDTO};

const SHORTEST_TEXT: usize = 2;
/// More do not help to choose.
const MOST_TOWNS: usize = 5;

/// Town, province or state, country, latitude and longitude.
const TOWNS: [(&str, &str, &str, f64, f64); 78] = [
    // Québec
    ("Montréal", "Québec", "Canada", 45.5017, -73.5673),
    ("Québec", "Québec", "Canada", 46.8139, -71.208),
    ("Laval", "Québec", "Canada", 45.6066, -73.7124),
    ("Longueuil", "Québec", "Canada", 45.5312, -73.5181),
    ("Gatineau", "Québec", "Canada", 45.4765, -75.7013),
    ("Sherbrooke", "Québec", "Canada", 45.4042, -71.8929),
    ("Trois-Rivières", "Québec", "Canada", 46.3432, -72.5432),
    ("Saguenay", "Québec", "Canada", 48.4284, -71.0685),
    ("Lévis", "Québec", "Canada", 46.8033, -71.1779),
    ("Terrebonne", "Québec", "Canada", 45.7001, -73.647),
    ("Saint-Jean-sur-Richelieu", "Québec", "Canada", 45.3071, -73.2626),
    ("Drummondville", "Québec", "Canada", 45.8838, -72.4843),
    ("Granby", "Québec", "Canada", 45.4, -72.7333),
    ("Saint-Jérôme", "Québec", "Canada", 45.7804, -74.0036),
    ("Rimouski", "Québec", "Canada", 48.4489, -68.5236),
    ("Gaspé", "Québec", "Canada", 48.8316, -64.4869),
    ("Percé", "Québec", "Canada", 48.5244, -64.2128),
    ("Baie-Saint-Paul", "Québec", "Canada", 47.4413, -70.4988),
    ("La Malbaie", "Québec", "Canada", 47.6553, -70.1536),
    ("Tadoussac", "Québec", "Canada", 48.1444, -69.7186),
    ("Mont-Tremblant", "Québec", "Canada", 46.1185, -74.5962),
    ("Magog", "Québec", "Canada", 45.2668, -72.1494),
    ("Sainte-Agathe-des-Monts", "Québec", "Canada", 46.0501, -74.2825),
    ("Rivière-du-Loup", "Québec", "Canada", 47.8359, -69.5359),
    ("Matane", "Québec", "Canada", 48.8424, -67.5301),
    ("Sept-Îles", "Québec", "Canada", 50.2167, -66.3833),
    ("Val-d'Or", "Québec", "Canada", 48.1, -77.7833),
    ("Rouyn-Noranda", "Québec", "Canada", 48.2366, -79.0231),
    ("Îles-de-la-Madeleine", "Québec", "Canada", 47.3869, -61.8628),
    ("Victoriaville", "Québec", "Canada", 46.05, -71.9667),
    ("Saint-Hyacinthe", "Québec", "Canada", 45.6307, -72.957),
    ("Sorel-Tracy", "Québec", "Canada", 46.0427, -73.1128),
    ("Joliette", "Québec", "Canada", 46.0247, -73.4411),
    ("Shawinigan", "Québec", "Canada", 46.5668, -72.7491),
    ("Alma", "Québec", "Canada", 48.55, -71.65),
    // Canada
    ("Ottawa", "Ontario", "Canada", 45.4215, -75.6972),
    ("Toronto", "Ontario", "Canada", 43.6532, -79.3832),
    ("Niagara Falls", "Ontario", "Canada", 43.0896, -79.0849),
    ("Vancouver", "British Columbia", "Canada", 49.2827, -123.1207),
    ("Victoria", "British Columbia", "Canada", 48.4284, -123.3656),
    ("Banff", "Alberta", "Canada", 51.1784, -115.5708),
    ("Calgary", "Alberta", "Canada", 51.0447, -114.0719),
    ("Halifax", "Nova Scotia", "Canada", 44.6488, -63.5752),
    ("Charlottetown", "Prince Edward Island", "Canada", 46.2382, -63.1311),
    ("Moncton", "New Brunswick", "Canada", 46.0878, -64.7782),
    // France & Europe
    ("Paris", "Île-de-France", "France", 48.8566, 2.3522),
    ("Lyon", "Auvergne-Rhône-Alpes", "France", 45.764, 4.8357),
    ("Marseille", "Provence-Alpes-Côte d'Azur", "France", 43.2965, 5.3698),
    ("Nice", "Provence-Alpes-Côte d'Azur", "France", 43.7102, 7.262),
    ("Bordeaux", "Nouvelle-Aquitaine", "France", 44.8378, -0.5792),
    ("Toulouse", "Occitanie", "France", 43.6047, 1.4442),
    ("Strasbourg", "Grand Est", "France", 48.5734, 7.7521),
    ("London", "England", "United Kingdom", 51.5072, -0.1276),
    ("Rome", "Lazio", "Italy", 41.9028, 12.4964),
    ("Venice", "Veneto", "Italy", 45.4408, 12.3155),
    ("Florence", "Tuscany", "Italy", 43.7696, 11.2558),
    ("Barcelona", "Catalonia", "Spain", 41.3874, 2.1686),
    ("Madrid", "Community of Madrid", "Spain", 40.4168, -3.7038),
    ("Lisbon", "Lisbon", "Portugal", 38.7223, -9.1393),
    ("Geneva", "Geneva", "Switzerland", 46.2044, 6.1432),
    ("Brussels", "Brussels", "Belgium", 50.8503, 4.3517),
    ("Amsterdam", "North Holland", "Netherlands", 52.3676, 4.9041),
    ("Athens", "Attica", "Greece", 37.9838, 23.7275),
    // USA & Travel
    ("New York", "New York", "United States", 40.7128, -74.006),
    ("Boston", "Massachusetts", "United States", 42.3601, -71.0589),
    ("Old Orchard Beach", "Maine", "United States", 43.5179, -70.3773),
    ("Miami", "Florida", "United States", 25.7617, -80.1918),
    ("Fort Lauderdale", "Florida", "United States", 26.1224, -80.1373),
    ("Orlando", "Florida", "United States", 28.5383, -81.3792),
    ("Washington", "District of Columbia", "United States", 38.9072, -77.0369),
    ("Chicago", "Illinois", "United States", 41.8781, -87.6298),
    ("San Francisco", "California", "United States", 37.7749, -122.4194),
    ("Los Angeles", "California", "United States", 34.0522, -118.2437),
    ("Las Vegas", "Nevada", "United States", 36.1699, -115.1398),
    ("Cancún", "Quintana Roo", "Mexico", 21.1619, -86.8515),
    ("Varadero", "Matanzas", "Cuba", 23.1568, -81.2444),
    ("Punta Cana", "La Altagracia", "Dominican Republic", 18.5601, -68.3725),
    ("Tokyo", "Tokyo", "Japan", 35.6762, 139.6503),
];

/// The towns whose name, province or country contains this text. Those that begin with it are first.
pub fn find_known_places(text: &str) -> Vec<PlaceSuggestionDTO> {
    let key = search_key(text.trim());
    if key.chars().count() < SHORTEST_TEXT {
        return Vec::new();
    }
    let contains = |(city, state, country, ..): &&(&str, &str, &str, f64, f64)| {
        search_key(&format!("{city} {state} {country}")).contains(&key)
    };
    let mut found: Vec<_> = TOWNS.iter().filter(contains).collect();
    found.sort_by_cached_key(|town| (!search_key(town.0).starts_with(&key), natural_key(town.0)));
    found.into_iter().take(MOST_TOWNS).map(suggestion).collect()
}

/// The town with exactly this name, whatever its accents and its case.
pub fn town_named(name: &str) -> Option<PlaceSuggestionDTO> {
    let key = search_key(name.trim());
    TOWNS.iter().find(|town| search_key(town.0) == key).map(suggestion)
}

/// A town written alone, or with its province or its country: `Percé, Québec`.
pub fn place_named(text: &str) -> Option<PlaceSuggestionDTO> {
    let (city, rest) = text.split_once(',').unwrap_or((text, ""));
    let town = town_named(city)?;
    let label = search_key(&town.label);
    rest.split(',').all(|part| label.contains(&search_key(part.trim()))).then_some(town)
}

fn suggestion(&(city, state, country, latitude, longitude): &(&str, &str, &str, f64, f64)) -> PlaceSuggestionDTO {
    PlaceSuggestionDTO {
        id: format!("local:{city}:{state}:{country}"),
        label: format!("{city}, {state}, {country}"),
        city: city.to_string(),
        state: state.to_string(),
        country: country.to_string(),
        sublocation: None,
        latitude: Some(latitude),
        longitude: Some(longitude),
        source: PlaceSource::Local,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cities(text: &str) -> Vec<String> {
        find_known_places(text).into_iter().map(|place| place.city).collect()
    }

    #[test]
    fn finds_a_town_without_its_accents() {
        assert_eq!(cities("montre"), ["Montréal"]);
        assert_eq!(cities("PERCE"), ["Percé"]);
        assert_eq!(town_named("montreal").unwrap().label, "Montréal, Québec, Canada");
        assert_eq!(town_named("mont"), None);
    }

    #[test]
    fn puts_the_names_that_begin_with_the_text_first() {
        assert_eq!(cities("qu")[0], "Québec");
        assert!(cities("italy").contains(&"Rome".to_string()));
    }

    #[test]
    fn a_short_or_unknown_text_finds_nothing() {
        assert!(cities(" a ").is_empty() && cities("Xyz").is_empty());
        assert_eq!(cities("canada").len(), MOST_TOWNS);
    }

    #[test]
    fn a_town_can_come_with_its_province() {
        let town = |text: &str| place_named(text).map(|place| place.city);
        assert_eq!(town("percé, quebec"), Some("Percé".into()));
        assert_eq!(town(" Paris , France"), Some("Paris".into()));
        assert_eq!((town("Paris, Ontario"), town("chez mamie"), town("")), (None, None, None));
    }
}
