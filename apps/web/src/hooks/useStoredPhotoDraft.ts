import { useEffect, useMemo, useRef, useState } from "react";
import type { MediaMetadataDTO, MediaMetadataPatchDTO, UILanguage } from "../types/domain";
import { formatExistingExifDate, parseNaturalDate } from "../utils/dateParser";
import { photoPeople, photoPlaceParts } from "../utils/photoFields";
import type { PlaceSuggestion } from "../utils/placeSearch";
import { splitNames } from "../utils/photoDraft";

export interface StoredFields {
  date: string;
  place: string;
  people: string;
  caption: string;
}

const EMPTY: StoredFields = { date: "", place: "", people: "", caption: "" };
const FIELDS = Object.keys(EMPTY) as Array<keyof StoredFields>;

/** What the file already says, written the way the form shows it. */
function storedFields(photo: MediaMetadataDTO, language: UILanguage): StoredFields {
  return {
    date: formatExistingExifDate(photo.captureDateRaw, language) ?? "",
    place: photoPlaceParts(photo).join(", "),
    people: photoPeople(photo).join(", "),
    caption: photo.caption ?? "",
  };
}

/** A form that shows what a photo already says. Only the fields that changed are saved. */
export function useStoredPhotoDraft(photo: MediaMetadataDTO | null, language: UILanguage) {
  const filePath = photo?.filePath ?? null;
  const stored = useMemo(() => (photo ? storedFields(photo, language) : EMPTY), [language, photo]);
  const [fields, setFields] = useState(EMPTY);
  const [chosenPlace, setChosenPlace] = useState<PlaceSuggestion | null>(null);
  const syncedRef = useRef<{ filePath: string | null; stored: StoredFields } | null>(null);

  // Fill the form for each photo. When the same photo is read again, only the fields that were
  // not touched follow the new values.
  useEffect(() => {
    const before = syncedRef.current;
    const isSamePhoto = before?.filePath === filePath;
    syncedRef.current = { filePath, stored };
    setFields((current) => {
      const next = { ...stored };
      for (const field of FIELDS) {
        if (isSamePhoto && current[field] !== before.stored[field]) next[field] = current[field];
      }
      return next;
    });
    if (!isSamePhoto) setChosenPlace(null);
  }, [filePath, stored]);

  const parsedDate = useMemo(
    () => parseNaturalDate(fields.date, language),
    [fields.date, language],
  );

  const patch = useMemo(() => {
    const changes: MediaMetadataPatchDTO = {};
    if (fields.date.trim() !== stored.date && parsedDate) {
      changes.exifDateString = parsedDate.exifDateString;
      changes.iptcDateString = parsedDate.iptcDateString;
    }
    const place = fields.place.trim();
    if (chosenPlace) {
      const { latitude, longitude, city, state, country, sublocation } = chosenPlace;
      changes.gps = { latitude, longitude };
      if (city) changes.city = city;
      if (state) changes.state = state;
      if (country) changes.country = country;
      if (sublocation) changes.sublocation = sublocation;
    } else if (place && place !== stored.place) {
      changes.sublocation = place;
    }
    const people = splitNames(fields.people);
    if (people.length > 0 && people.join(", ") !== stored.people) changes.people = people;
    // An erased caption is saved too.
    const caption = fields.caption.trim();
    if (caption !== stored.caption.trim()) changes.caption = caption;
    return Object.keys(changes).length > 0 ? changes : null;
  }, [chosenPlace, fields, parsedDate, stored]);

  return {
    fields,
    /** Typing another place forgets the one that was chosen in the list. */
    setField: (field: keyof StoredFields, value: string) => {
      setFields((current) => ({ ...current, [field]: value }));
      if (field === "place") setChosenPlace(null);
    },
    choosePlace: (place: PlaceSuggestion) => {
      setFields((current) => ({ ...current, place: place.label }));
      setChosenPlace(place);
    },
    parsedDate,
    patch,
    /** The place that the person is looking for, or nothing when there is no need to search. */
    placeQuery: chosenPlace || fields.place.trim() === stored.place ? "" : fields.place,
  };
}

export type StoredPhotoDraft = ReturnType<typeof useStoredPhotoDraft>;
