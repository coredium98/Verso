import { useState } from "react";
import type { PlaceSuggestionDTO, UILanguage } from "../types/domain";
import { useAnswer } from "./useAnswer";

/** The core looks online from this length. */
const SHORTEST_ONLINE_TEXT = 3;
const MOST_PLACES = 8;
const NOTHING: PlaceSuggestionDTO[] = [];

export type PlaceSearch = ReturnType<typeof usePlaceSearch>;

/**
 * Places for what the person types: the towns of Verso. Those of OpenStreetMap come only when the
 * person asks for them with `searchOnline`, since the text then leaves the computer.
 */
export function usePlaceSearch(query: string, language: UILanguage, limit = MOST_PLACES) {
  const text = query.trim();
  const [asked, setAsked] = useState({ text: "", attempt: 0 });
  const isAsked = text !== "" && asked.text === text;
  const towns = useAnswer("findKnownPlaces", text ? { text } : null, { scope: String(!text) });
  const all = useAnswer("searchPlaces", isAsked ? { query: text, language } : null, {
    change: asked.attempt,
  });
  const online = isAsked ? all : { answer: undefined, isReading: false };
  const hasFailed = online.answer === null && !online.isReading;
  const suggestions = (online.answer ?? towns.answer ?? NOTHING).slice(0, limit);
  const canSearch = text.length >= SHORTEST_ONLINE_TEXT && (!isAsked || hasFailed);
  return {
    suggestions,
    isSearching: online.isReading,
    hasFailed,
    /** OpenStreetMap answered, and knows nothing more. */
    isUnknown: Boolean(online.answer?.every(({ source }) => source !== "openstreetmap")),
    searchOnline: canSearch
      ? () => setAsked(({ attempt }) => ({ text, attempt: attempt + 1 }))
      : undefined,
  };
}
