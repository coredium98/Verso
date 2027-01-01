import type { MediaMetadataPatchDTO, PlaceSuggestionDTO } from "../types/domain";
import { placePatch } from "./photoEdits";
import { photoPlace, type PlaceFields } from "./photoFields";

/** A place of the list, or what the person typed. */
export interface DraftPlace {
  query: string;
  chosen: PlaceSuggestionDTO | null;
}

/** The place of another photo, as if it came from the list. */
export function placeOfPhoto(place: PlaceFields): PlaceSuggestionDTO {
  const label = photoPlace(place) ?? "";
  return {
    id: `photo:${label}`,
    label,
    city: place.city ?? "",
    state: place.state ?? "",
    country: place.country ?? "",
    sublocation: place.sublocation ?? undefined,
    latitude: place.gps?.latitude ?? null,
    longitude: place.gps?.longitude ?? null,
    source: "photo",
  };
}

/** What a chosen place writes in a photo. */
export function chosenPlacePatch(place: PlaceSuggestionDTO): MediaMetadataPatchDTO {
  const { latitude, longitude } = place;
  const gps = latitude !== null && longitude !== null ? { latitude, longitude } : undefined;
  const { city, state, country, sublocation } = place;
  return placePatch({ gps, city, state, country, sublocation });
}

export const NO_PLACE: DraftPlace = { query: "", chosen: null };

/** "Louvre, Paris", "Paris", or what was typed. */
export function draftPlaceLabel({ query, chosen }: DraftPlace): string {
  if (!chosen) return query.trim();
  if (chosen.sublocation) return [chosen.sublocation, chosen.city].filter(Boolean).join(", ");
  return chosen.city || chosen.label;
}

export function splitNames(text: string): string[] {
  return text
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

export interface DraftFields {
  date: string;
  place: DraftPlace;
  people: string;
  caption: string;
}

/** What to write in the photos: only the fields that the person filled. */
export function buildPatch({ date, place, people, caption }: DraftFields) {
  const patch: MediaMetadataPatchDTO = {};
  if (date.trim()) patch.dateText = date.trim();
  const { chosen, query } = place;
  if (chosen) {
    // An empty name removes the one of the previous place.
    const { city, state, country } = chosen;
    Object.assign(patch, chosenPlacePatch(chosen), { city, state, country });
  } else if (query.trim()) {
    patch.sublocation = query.trim();
  }
  if (people.trim()) patch.people = splitNames(people);
  if (caption.trim()) patch.caption = caption.trim();
  return Object.keys(patch).length > 0 ? patch : null;
}
