import type { MediaMetadataPatchDTO } from "../types/domain";
import type { ParsedDateResult } from "./dateParser";
import type { PlaceSuggestion } from "./placeSearch";

/** A place of the list, or what the person typed. */
export interface DraftPlace {
  query: string;
  chosen: PlaceSuggestion | null;
}

export const NO_PLACE: DraftPlace = { query: "", chosen: null };

/** "Louvre, Paris", "Paris", or what was typed. */
export function draftPlaceLabel({ query, chosen }: DraftPlace): string {
  if (!chosen) return query.trim();
  if (chosen.sublocation) return `${chosen.sublocation}, ${chosen.city}`;
  return chosen.city || chosen.label;
}

export function splitNames(text: string): string[] {
  return text
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

export interface DraftFields {
  parsedDate: ParsedDateResult | null;
  place: DraftPlace;
  people: string;
  caption: string;
}

/** What to write in the photos: only the fields that the person filled. */
export function buildPatch({ parsedDate, place, people, caption }: DraftFields) {
  const patch: MediaMetadataPatchDTO = {};
  if (parsedDate) {
    patch.exifDateString = parsedDate.exifDateString;
    patch.iptcDateString = parsedDate.iptcDateString;
  }
  const { chosen, query } = place;
  if (chosen) {
    patch.gps = { latitude: chosen.latitude, longitude: chosen.longitude };
    patch.city = chosen.city;
    patch.state = chosen.state;
    patch.country = chosen.country;
    if (chosen.sublocation) patch.sublocation = chosen.sublocation;
  } else if (query.trim()) {
    patch.sublocation = query.trim();
  }
  if (people.trim()) patch.people = splitNames(people);
  if (caption.trim()) patch.caption = caption.trim();
  else if (parsedDate?.circaCaption) patch.caption = parsedDate.circaCaption;
  return Object.keys(patch).length > 0 ? patch : null;
}
