import { useEffect, useMemo } from "react";
import type { UILanguage } from "../types/domain";
import {
  searchLocalPlaces,
  searchOpenStreetMapPlaces,
  type PlaceSuggestion,
} from "../utils/placeSearch";
import { useScopedState } from "./useScopedState";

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
  const isLongEnough = text.length >= 3;
  const [online, setOnline] = useScopedState<PlaceSuggestion[]>(isLongEnough, []);
  const [isAnswered, setIsAnswered] = useScopedState(`${language}::${text}`, false);

  useEffect(() => {
    if (!isLongEnough) return;
    const search = new AbortController();
    const timer = window.setTimeout(() => {
      void searchOpenStreetMapPlaces(text, language, search.signal)
        .then((places) => {
          if (!search.signal.aborted) setOnline(places);
        })
        // Without a connection, the places of the app remain.
        .catch(() => {})
        .finally(() => {
          if (!search.signal.aborted) setIsAnswered(true);
        });
    }, PAUSE_BEFORE_ONLINE_SEARCH_MS);
    return () => {
      window.clearTimeout(timer);
      search.abort();
    };
  }, [isLongEnough, language, setIsAnswered, setOnline, text]);

  const suggestions = useMemo(() => {
    const localCities = new Set(local.map(cityKey));
    // A museum or a park stays, even when its city is already in the list.
    const others = online.filter((place) => place.sublocation || !localCities.has(cityKey(place)));
    return [...local, ...others].slice(0, limit);
  }, [limit, local, online]);

  return { suggestions, isSearching: isLongEnough && !isAnswered };
}
