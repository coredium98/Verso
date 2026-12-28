import { useMemo, useState } from "react";
import type { MediaMetadataPatchDTO, UILanguage } from "../types/domain";
import { parseNaturalDate, type ParsedDateResult } from "../utils/dateParser";
import type { PlaceSuggestion } from "../utils/placeSearch";

/** A place of the list, or what the person typed. */
export interface DraftPlace {
  query: string;
  chosen: PlaceSuggestion | null;
}

const NO_PLACE: DraftPlace = { query: "", chosen: null };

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

interface DraftFields {
  parsedDate: ParsedDateResult | null;
  place: DraftPlace;
  people: string;
  caption: string;
}

/** What to write in the photos: only the fields that the person filled. */
function buildPatch({ parsedDate, place, people, caption }: DraftFields) {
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

/** The form beside the photos, before it is saved. */
export function usePhotoDraft(language: UILanguage) {
  const [date, setDate] = useState("");
  const [place, setPlace] = useState(NO_PLACE);
  const [people, setPeople] = useState("");
  const [caption, setCaption] = useState("");
  /** The date and the place saved last, to use them again on other photos. */
  const [lastSaved, setLastSaved] = useState<{ date: string; place: DraftPlace } | null>(null);

  const parsedDate = useMemo(() => parseNaturalDate(date, language), [date, language]);
  const patch = useMemo(
    () => buildPatch({ parsedDate, place, people, caption }),
    [caption, parsedDate, people, place],
  );

  return {
    date,
    setDate,
    parsedDate,
    place,
    setPlace,
    people,
    setPeople,
    caption,
    setCaption,
    patch,
    clear: () => {
      setDate("");
      setPlace(NO_PLACE);
      setPeople("");
      setCaption("");
    },
    rememberSaved: () => {
      if (date.trim() || place.query.trim() || place.chosen) setLastSaved({ date, place });
    },
    reuseLastSaved: lastSaved
      ? () => {
          if (lastSaved.date) setDate(lastSaved.date);
          if (draftPlaceLabel(lastSaved.place)) setPlace(lastSaved.place);
        }
      : null,
  };
}

export type PhotoDraft = ReturnType<typeof usePhotoDraft>;
