import { versoBridge } from "../bridge/client";

export interface PlaceSuggestion {
  id: string;
  label: string;
  city: string;
  state: string;
  country: string;
  sublocation?: string;
  latitude: number;
  longitude: number;
  source: "local" | "openstreetmap";
}

interface LocalPlaceSeed {
  city: string;
  state: string;
  country: string;
  lat: number;
  lon: number;
}

const LOCAL_PLACES: LocalPlaceSeed[] = [
  // Québec
  { city: "Montréal", state: "Québec", country: "Canada", lat: 45.5017, lon: -73.5673 },
  { city: "Québec", state: "Québec", country: "Canada", lat: 46.8139, lon: -71.208 },
  { city: "Laval", state: "Québec", country: "Canada", lat: 45.6066, lon: -73.7124 },
  { city: "Longueuil", state: "Québec", country: "Canada", lat: 45.5312, lon: -73.5181 },
  { city: "Gatineau", state: "Québec", country: "Canada", lat: 45.4765, lon: -75.7013 },
  { city: "Sherbrooke", state: "Québec", country: "Canada", lat: 45.4042, lon: -71.8929 },
  { city: "Trois-Rivières", state: "Québec", country: "Canada", lat: 46.3432, lon: -72.5432 },
  { city: "Saguenay", state: "Québec", country: "Canada", lat: 48.4284, lon: -71.0685 },
  { city: "Lévis", state: "Québec", country: "Canada", lat: 46.8033, lon: -71.1779 },
  { city: "Terrebonne", state: "Québec", country: "Canada", lat: 45.7001, lon: -73.647 },
  {
    city: "Saint-Jean-sur-Richelieu",
    state: "Québec",
    country: "Canada",
    lat: 45.3071,
    lon: -73.2626,
  },
  { city: "Drummondville", state: "Québec", country: "Canada", lat: 45.8838, lon: -72.4843 },
  { city: "Granby", state: "Québec", country: "Canada", lat: 45.4, lon: -72.7333 },
  { city: "Saint-Jérôme", state: "Québec", country: "Canada", lat: 45.7804, lon: -74.0036 },
  { city: "Rimouski", state: "Québec", country: "Canada", lat: 48.4489, lon: -68.5236 },
  { city: "Gaspé", state: "Québec", country: "Canada", lat: 48.8316, lon: -64.4869 },
  { city: "Percé", state: "Québec", country: "Canada", lat: 48.5244, lon: -64.2128 },
  { city: "Baie-Saint-Paul", state: "Québec", country: "Canada", lat: 47.4413, lon: -70.4988 },
  { city: "La Malbaie", state: "Québec", country: "Canada", lat: 47.6553, lon: -70.1536 },
  { city: "Tadoussac", state: "Québec", country: "Canada", lat: 48.1444, lon: -69.7186 },
  { city: "Mont-Tremblant", state: "Québec", country: "Canada", lat: 46.1185, lon: -74.5962 },
  { city: "Magog", state: "Québec", country: "Canada", lat: 45.2668, lon: -72.1494 },
  {
    city: "Sainte-Agathe-des-Monts",
    state: "Québec",
    country: "Canada",
    lat: 46.0501,
    lon: -74.2825,
  },
  { city: "Rivière-du-Loup", state: "Québec", country: "Canada", lat: 47.8359, lon: -69.5359 },
  { city: "Matane", state: "Québec", country: "Canada", lat: 48.8424, lon: -67.5301 },
  { city: "Sept-Îles", state: "Québec", country: "Canada", lat: 50.2167, lon: -66.3833 },
  { city: "Val-d'Or", state: "Québec", country: "Canada", lat: 48.1, lon: -77.7833 },
  { city: "Rouyn-Noranda", state: "Québec", country: "Canada", lat: 48.2366, lon: -79.0231 },
  { city: "Îles-de-la-Madeleine", state: "Québec", country: "Canada", lat: 47.3869, lon: -61.8628 },
  { city: "Victoriaville", state: "Québec", country: "Canada", lat: 46.05, lon: -71.9667 },
  { city: "Saint-Hyacinthe", state: "Québec", country: "Canada", lat: 45.6307, lon: -72.957 },
  { city: "Sorel-Tracy", state: "Québec", country: "Canada", lat: 46.0427, lon: -73.1128 },
  { city: "Joliette", state: "Québec", country: "Canada", lat: 46.0247, lon: -73.4411 },
  { city: "Shawinigan", state: "Québec", country: "Canada", lat: 46.5668, lon: -72.7491 },
  { city: "Alma", state: "Québec", country: "Canada", lat: 48.55, lon: -71.65 },
  // Canada
  { city: "Ottawa", state: "Ontario", country: "Canada", lat: 45.4215, lon: -75.6972 },
  { city: "Toronto", state: "Ontario", country: "Canada", lat: 43.6532, lon: -79.3832 },
  { city: "Niagara Falls", state: "Ontario", country: "Canada", lat: 43.0896, lon: -79.0849 },
  { city: "Vancouver", state: "British Columbia", country: "Canada", lat: 49.2827, lon: -123.1207 },
  { city: "Victoria", state: "British Columbia", country: "Canada", lat: 48.4284, lon: -123.3656 },
  { city: "Banff", state: "Alberta", country: "Canada", lat: 51.1784, lon: -115.5708 },
  { city: "Calgary", state: "Alberta", country: "Canada", lat: 51.0447, lon: -114.0719 },
  { city: "Halifax", state: "Nova Scotia", country: "Canada", lat: 44.6488, lon: -63.5752 },
  {
    city: "Charlottetown",
    state: "Prince Edward Island",
    country: "Canada",
    lat: 46.2382,
    lon: -63.1311,
  },
  { city: "Moncton", state: "New Brunswick", country: "Canada", lat: 46.0878, lon: -64.7782 },
  // France & Europe
  { city: "Paris", state: "Île-de-France", country: "France", lat: 48.8566, lon: 2.3522 },
  { city: "Lyon", state: "Auvergne-Rhône-Alpes", country: "France", lat: 45.764, lon: 4.8357 },
  {
    city: "Marseille",
    state: "Provence-Alpes-Côte d'Azur",
    country: "France",
    lat: 43.2965,
    lon: 5.3698,
  },
  {
    city: "Nice",
    state: "Provence-Alpes-Côte d'Azur",
    country: "France",
    lat: 43.7102,
    lon: 7.262,
  },
  { city: "Bordeaux", state: "Nouvelle-Aquitaine", country: "France", lat: 44.8378, lon: -0.5792 },
  { city: "Toulouse", state: "Occitanie", country: "France", lat: 43.6047, lon: 1.4442 },
  { city: "Strasbourg", state: "Grand Est", country: "France", lat: 48.5734, lon: 7.7521 },
  { city: "London", state: "England", country: "United Kingdom", lat: 51.5072, lon: -0.1276 },
  { city: "Rome", state: "Lazio", country: "Italy", lat: 41.9028, lon: 12.4964 },
  { city: "Venice", state: "Veneto", country: "Italy", lat: 45.4408, lon: 12.3155 },
  { city: "Florence", state: "Tuscany", country: "Italy", lat: 43.7696, lon: 11.2558 },
  { city: "Barcelona", state: "Catalonia", country: "Spain", lat: 41.3874, lon: 2.1686 },
  { city: "Madrid", state: "Community of Madrid", country: "Spain", lat: 40.4168, lon: -3.7038 },
  { city: "Lisbon", state: "Lisbon", country: "Portugal", lat: 38.7223, lon: -9.1393 },
  { city: "Geneva", state: "Geneva", country: "Switzerland", lat: 46.2044, lon: 6.1432 },
  { city: "Brussels", state: "Brussels", country: "Belgium", lat: 50.8503, lon: 4.3517 },
  { city: "Amsterdam", state: "North Holland", country: "Netherlands", lat: 52.3676, lon: 4.9041 },
  { city: "Athens", state: "Attica", country: "Greece", lat: 37.9838, lon: 23.7275 },
  // USA & Travel
  { city: "New York", state: "New York", country: "United States", lat: 40.7128, lon: -74.006 },
  { city: "Boston", state: "Massachusetts", country: "United States", lat: 42.3601, lon: -71.0589 },
  {
    city: "Old Orchard Beach",
    state: "Maine",
    country: "United States",
    lat: 43.5179,
    lon: -70.3773,
  },
  { city: "Miami", state: "Florida", country: "United States", lat: 25.7617, lon: -80.1918 },
  {
    city: "Fort Lauderdale",
    state: "Florida",
    country: "United States",
    lat: 26.1224,
    lon: -80.1373,
  },
  { city: "Orlando", state: "Florida", country: "United States", lat: 28.5383, lon: -81.3792 },
  {
    city: "Washington",
    state: "District of Columbia",
    country: "United States",
    lat: 38.9072,
    lon: -77.0369,
  },
  { city: "Chicago", state: "Illinois", country: "United States", lat: 41.8781, lon: -87.6298 },
  {
    city: "San Francisco",
    state: "California",
    country: "United States",
    lat: 37.7749,
    lon: -122.4194,
  },
  {
    city: "Los Angeles",
    state: "California",
    country: "United States",
    lat: 34.0522,
    lon: -118.2437,
  },
  { city: "Las Vegas", state: "Nevada", country: "United States", lat: 36.1699, lon: -115.1398 },
  { city: "Cancún", state: "Quintana Roo", country: "Mexico", lat: 21.1619, lon: -86.8515 },
  { city: "Varadero", state: "Matanzas", country: "Cuba", lat: 23.1568, lon: -81.2444 },
  {
    city: "Punta Cana",
    state: "La Altagracia",
    country: "Dominican Republic",
    lat: 18.5601,
    lon: -68.3725,
  },
  { city: "Tokyo", state: "Tokyo", country: "Japan", lat: 35.6762, lon: 139.6503 },
];

function normalizeQuery(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function searchLocalPlaces(query: string, limit = 6): PlaceSuggestion[] {
  const norm = normalizeQuery(query);
  if (norm.length < 2) return [];

  const matches = LOCAL_PLACES.filter((p) => {
    const hay = normalizeQuery(`${p.city} ${p.state} ${p.country}`);
    return hay.includes(norm);
  }).sort((a, b) => {
    const aStarts = normalizeQuery(a.city).startsWith(norm) ? 0 : 1;
    const bStarts = normalizeQuery(b.city).startsWith(norm) ? 0 : 1;
    if (aStarts !== bStarts) return aStarts - bStarts;
    return a.city.localeCompare(b.city);
  });

  return matches.slice(0, limit).map((p) => ({
    id: `local:${p.city}:${p.state}:${p.country}`,
    label: `${p.city}, ${p.state}, ${p.country}`,
    city: p.city,
    state: p.state,
    country: p.country,
    latitude: p.lat,
    longitude: p.lon,
    source: "local",
  }));
}

interface NominatimItem {
  place_id: number;
  name?: string;
  display_name: string;
  lat: string;
  lon: string;
  address?: {
    tourism?: string;
    museum?: string;
    historic?: string;
    amenity?: string;
    leisure?: string;
    building?: string;
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    state?: string;
    country?: string;
  };
}

export async function searchOpenStreetMapPlaces(
  query: string,
  language: "fr" | "en",
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];

  // Inside native macOS / Tauri shell, proxy through native URLSession/reqwest to avoid WKWebView CORS limits.
  if (
    typeof window !== "undefined" &&
    (window.webkit?.messageHandlers?.verso || window.__TAURI_INTERNALS__)
  ) {
    const results = await versoBridge.invoke("searchPlaces", { query: trimmed, language });
    if (signal?.aborted) return [];
    return results;
  }

  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&q=${encodeURIComponent(trimmed)}`;
  const response = await fetch(url, {
    signal,
    headers: {
      "Accept-Language": language,
    },
  });
  if (!response.ok) {
    return [];
  }

  const items = (await response.json()) as NominatimItem[];
  return items.map((item) => {
    const addr = item.address ?? {};
    const city = addr.city ?? addr.town ?? addr.village ?? addr.municipality ?? "";
    const state = addr.state ?? "";
    const country = addr.country ?? "";
    const poiCandidate =
      item.name?.trim() ??
      addr.museum ??
      addr.tourism ??
      addr.historic ??
      addr.amenity ??
      addr.leisure ??
      addr.building;
    const sublocation =
      poiCandidate &&
      poiCandidate.toLowerCase() !== city.toLowerCase() &&
      poiCandidate.toLowerCase() !== country.toLowerCase()
        ? poiCandidate
        : undefined;
    return {
      id: `osm:${item.place_id}`,
      label: item.display_name,
      city: city || sublocation || trimmed,
      state,
      country,
      sublocation,
      latitude: Number(item.lat),
      longitude: Number(item.lon),
      source: "openstreetmap",
    };
  });
}
