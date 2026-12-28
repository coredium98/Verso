import { useEffect, useMemo, useState } from "react";
import type { UILanguage } from "../types/domain";
import {
  searchLocalPlaces,
  searchOpenStreetMapPlaces,
  type PlaceSuggestion,
} from "../utils/placeSearch";

const PAUSE_BEFORE_ONLINE_SEARCH_MS = 350;

interface PlaceSearchOptions {
  /** The text to look for. Empty or very short texts find nothing. */
  query: string;
  language: UILanguage;
  localLimit?: number;
  limit?: number;
}

const cityKey = (place: PlaceSuggestion) =>
  `${place.city.toLowerCase()}|${place.country.toLowerCase()}`;

/** Places for what the person types: at once from the app, then from OpenStreetMap. */
export function usePlaceSearch({ query, language, localLimit = 5, limit = 8 }: PlaceSearchOptions) {
  const text = query.trim();
  const local = useMemo(
    () => (text.length < 2 ? [] : searchLocalPlaces(text, localLimit)),
    [localLimit, text],
  );
  const [online, setOnline] = useState<PlaceSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  useEffect(() => {
    if (text.length < 3) {
      setOnline([]);
      setIsSearching(false);
      return;
    }
    const search = new AbortController();
    setIsSearching(true);
    const timer = window.setTimeout(() => {
      void searchOpenStreetMapPlaces(text, language, search.signal)
        .then((places) => {
          if (!search.signal.aborted) setOnline(places);
        })
        // Without a connection, the places of the app remain.
        .catch(() => {})
        .finally(() => {
          if (!search.signal.aborted) setIsSearching(false);
        });
    }, PAUSE_BEFORE_ONLINE_SEARCH_MS);
    return () => {
      window.clearTimeout(timer);
      search.abort();
    };
  }, [language, text]);

  const suggestions = useMemo(() => {
    const localCities = new Set(local.map(cityKey));
    // A museum or a park stays, even when its city is already in the list.
    const others = online.filter((place) => place.sublocation || !localCities.has(cityKey(place)));
    return [...local, ...others].slice(0, limit);
  }, [limit, local, online]);

  return { suggestions, isSearching };
}
