import type { PlaceSuggestionDTO, UILanguage } from "../types/domain";
import { useAnswer } from "./useAnswer";

const PAUSE_BEFORE_ONLINE_SEARCH_MS = 350;
/** The core looks online from this length. */
const SHORTEST_ONLINE_TEXT = 3;
const MOST_PLACES = 8;
const NOTHING: PlaceSuggestionDTO[] = [];

/** Places for what the person types: at once the towns of Verso, then also those of OpenStreetMap. */
export function usePlaceSearch(query: string, language: UILanguage, limit = MOST_PLACES) {
  const text = query.trim();
  const isOnline = text.length >= SHORTEST_ONLINE_TEXT;
  const towns = useAnswer("findKnownPlaces", text ? { text } : null, { scope: String(!text) });
  const all = useAnswer("searchPlaces", isOnline ? { query: text, language } : null, {
    scope: `${language}::${isOnline}`,
    pauseMs: PAUSE_BEFORE_ONLINE_SEARCH_MS,
  });
  const known = towns.answer ?? NOTHING;
  // The last places stay until the next ones, instead of an empty list after each letter.
  const isComplete = isOnline && (!all.isReading || known.length === 0);
  const suggestions = ((isComplete && all.answer) || known).slice(0, limit);
  return { suggestions, isSearching: all.isReading };
}
