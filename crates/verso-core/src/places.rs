//! Finds places by name with OpenStreetMap. Only the typed text leaves the computer.

use serde::{Deserialize, Serialize};
use std::time::Duration;

const SEARCH_URL: &str = "https://nominatim.openstreetmap.org/search";
const USER_AGENT: &str = concat!(
    "Verso/",
    env!("CARGO_PKG_VERSION"),
    " (https://github.com/coredium98/Verso)"
);
const TIMEOUT: Duration = Duration::from_secs(8);
const MIN_QUERY_LENGTH: usize = 3;
const MAX_RESULTS: &str = "6";

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlaceSuggestionDTO {
    pub id: String,
    pub label: String,
    pub city: String,
    pub state: String,
    pub country: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sublocation: Option<String>,
    pub latitude: f64,
    pub longitude: f64,
    pub source: &'static str,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct FoundAddress {
    museum: String,
    tourism: String,
    historic: String,
    amenity: String,
    leisure: String,
    building: String,
    city: String,
    town: String,
    village: String,
    municipality: String,
    state: String,
    country: String,
}

#[derive(Deserialize)]
struct FoundPlace {
    place_id: u64,
    name: Option<String>,
    display_name: String,
    lat: String,
    lon: String,
    #[serde(default)]
    address: FoundAddress,
}

fn ask(url: &str, query: &str, language: &str) -> Result<Vec<FoundPlace>, ureq::Error> {
    ureq::get(url)
        .config()
        .timeout_global(Some(TIMEOUT))
        .build()
        .header("User-Agent", USER_AGENT)
        .header(
            "Accept-Language",
            if language == "en" { "en" } else { "fr" },
        )
        .query("format", "jsonv2")
        .query("addressdetails", "1")
        .query("limit", MAX_RESULTS)
        .query("q", query)
        .call()?
        .body_mut()
        .read_json()
}

/// Places for what the person types. Without a connection, there are none.
pub fn search_places(query: &str, language: &str) -> Vec<PlaceSuggestionDTO> {
    let query = query.trim();
    if query.chars().count() < MIN_QUERY_LENGTH {
        return Vec::new();
    }
    let found = ask(SEARCH_URL, query, language).unwrap_or_default();
    found
        .into_iter()
        .filter_map(|place| suggestion(place, query))
        .collect()
}

fn suggestion(place: FoundPlace, query: &str) -> Option<PlaceSuggestionDTO> {
    let address = &place.address;
    let city = first_filled(&[
        &address.city,
        &address.town,
        &address.village,
        &address.municipality,
    ]);
    let point = first_filled(&[
        place.name.as_deref().unwrap_or_default(),
        &address.museum,
        &address.tourism,
        &address.historic,
        &address.amenity,
        &address.leisure,
        &address.building,
    ]);
    // For a city or a country, the name of the place says nothing more.
    let is_known = |name: &str| {
        let name = name.to_lowercase();
        [city.unwrap_or_default(), address.country.as_str()]
            .iter()
            .any(|known| known.to_lowercase() == name)
    };
    let sublocation = point.filter(|name| !is_known(name));
    Some(PlaceSuggestionDTO {
        id: format!("osm:{}", place.place_id),
        city: city.or(sublocation).unwrap_or(query).to_string(),
        state: address.state.clone(),
        country: address.country.clone(),
        sublocation: sublocation.map(str::to_string),
        latitude: place.lat.parse().ok()?,
        longitude: place.lon.parse().ok()?,
        source: "openstreetmap",
        label: place.display_name,
    })
}

fn first_filled<'a>(texts: &[&'a str]) -> Option<&'a str> {
    texts.iter().map(|text| text.trim()).find(|text| !text.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::thread;

    fn suggest(place: Value) -> Option<PlaceSuggestionDTO> {
        suggestion(serde_json::from_value(place).unwrap(), "typed text")
    }

    /// Answers one request on this computer and gives back what was asked.
    fn answer_once(
        status: &'static str,
        body: &'static str,
    ) -> (String, thread::JoinHandle<String>) {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/search", server.local_addr().unwrap());
        let request = thread::spawn(move || {
            let (mut stream, _) = server.accept().unwrap();
            let lines = BufReader::new(stream.try_clone().unwrap())
                .lines()
                .map(Result::unwrap);
            let request: Vec<String> = lines.take_while(|line| !line.is_empty()).collect();
            let length = body.len();
            write!(
                stream,
                "HTTP/1.1 {status}\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n{body}"
            )
            .unwrap();
            request.join("\n")
        });
        (url, request)
    }

    #[test]
    fn the_search_sends_the_text_and_the_language_and_reads_the_answer() {
        let body = r#"[{"place_id": 7, "name": "Québec", "display_name": "Québec, Canada", "lat": "46.8", "lon": "-71.2"}]"#;
        let (url, request) = answer_once("200 OK", body);
        let found = ask(&url, "Québec & Lévis", "en").unwrap();
        assert_eq!(found[0].display_name, "Québec, Canada");
        let request = request.join().unwrap().to_lowercase();
        assert!(
            request.contains("format=jsonv2&addressdetails=1"),
            "{request}"
        );
        assert!(request.contains("q=qu%c3%a9bec"), "{request}");
        assert!(request.contains("%26"), "{request}");
        assert!(request.contains("accept-language: en"), "{request}");
        assert!(
            request.contains(&format!("user-agent: {}", USER_AGENT.to_lowercase())),
            "{request}"
        );
    }

    #[test]
    fn a_refused_search_is_an_error() {
        let (url, request) = answer_once("429 Too Many Requests", "[]");
        assert!(ask(&url, "Québec", "fr").is_err());
        request.join().unwrap();
    }

    #[test]
    fn keeps_the_name_of_a_place_inside_its_city() {
        let place = suggest(json!({
            "place_id": 7, "name": "Musée du Louvre", "display_name": "Musée du Louvre, Paris",
            "lat": "48.86", "lon": "2.33",
            "address": { "city": "Paris", "state": "Île-de-France", "country": "France" }
        }))
        .unwrap();
        assert_eq!(place.id, "osm:7");
        assert_eq!(place.city, "Paris");
        assert_eq!(place.sublocation.as_deref(), Some("Musée du Louvre"));
        assert_eq!((place.latitude, place.longitude), (48.86, 2.33));
    }

    #[test]
    fn does_not_repeat_the_city_whatever_its_case() {
        let place = suggest(json!({
            "place_id": 8, "name": "ÉVREUX", "display_name": "Évreux, France",
            "lat": "49.02", "lon": "1.15", "address": { "town": "Évreux", "country": "France" }
        }))
        .unwrap();
        assert_eq!(place.city, "Évreux");
        assert_eq!(place.sublocation, None);
    }

    #[test]
    fn falls_back_to_the_typed_text_and_skips_unreadable_positions() {
        let bare = json!({ "place_id": 9, "name": null, "display_name": "?", "lat": "1", "lon": "2" });
        assert_eq!(suggest(bare).unwrap().city, "typed text");
        let broken = json!({ "place_id": 9, "display_name": "?", "lat": "north", "lon": "2" });
        assert_eq!(suggest(broken), None);
    }

    #[test]
    fn short_texts_never_leave_the_computer() {
        assert!(search_places(" ab ", "fr").is_empty());
    }
}
