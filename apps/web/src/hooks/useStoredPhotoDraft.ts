import { useMemo } from "react";
import type {
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  PlaceSuggestionDTO,
  UILanguage,
} from "../types/domain";
import { formatExistingExifDate } from "../utils/photoDate";
import { forgetDraft, isWholeList, typeFields, useTypedFields } from "../utils/draftStorage";
import { chosenPlacePatch, splitNames } from "../utils/photoDraft";
import { photoPeople, photoPlaceParts } from "../utils/photoFields";
import { useReadDate } from "./useReadDate";

export interface StoredFields {
  date: string;
  place: string;
  people: string;
  caption: string;
}

const EMPTY: StoredFields = { date: "", place: "", people: "", caption: "" };

/** What the file already says, written the way the form shows it. */
function storedFields(photo: MediaMetadataDTO, language: UILanguage): StoredFields {
  return {
    date: formatExistingExifDate(photo.captureDateRaw, language) ?? "",
    place: photoPlaceParts(photo).join(", "),
    people: photoPeople(photo).join(", "),
    caption: photo.caption ?? "",
  };
}

/** Names typed beside the photos are added to the ones that the photo already has. */
function withAddedPeople(stored: string, added: string): string {
  const names = new Set(splitNames(added));
  const isComplete = splitNames(stored).every((name) => names.has(name));
  return isComplete ? added : [stored, added].filter(Boolean).join(", ");
}

/**
 * A form that shows what a photo already says. Only the fields that changed are saved. What is
 * typed waits with the photo when the person goes to another one.
 */
export function useStoredPhotoDraft(photo: MediaMetadataDTO | null, language: UILanguage) {
  const filePath = photo?.filePath;
  const paths = useMemo(() => (filePath ? [filePath] : []), [filePath]);
  const stored = useMemo(() => (photo ? storedFields(photo, language) : EMPTY), [language, photo]);
  const typed = useTypedFields(paths);
  const chosenPlace = typed.place?.chosen ?? null;
  const fields: StoredFields = {
    date: typed.date ?? stored.date,
    place: chosenPlace?.label ?? typed.place?.query ?? stored.place,
    people:
      typed.people === undefined || isWholeList(paths, typed.people)
        ? (typed.people ?? stored.people)
        : withAddedPeople(stored.people, typed.people),
    caption: typed.caption ?? stored.caption,
  };
  const { date, place, people, caption } = fields;

  const typedDate = useReadDate(date, language);
  const isDateTyped = date.trim().length > 0 && date.trim() !== stored.date;
  const isDateUnreadable = isDateTyped && typedDate === null;
  const isDateErased = !date.trim() && stored.date !== "";

  const patch = useMemo(() => {
    // Saving the rest would lose this text.
    if (isDateUnreadable) return null;
    const changes: MediaMetadataPatchDTO = {};
    // An erased field takes away what the photo says.
    if (isDateTyped || isDateErased) changes.dateText = date.trim();
    if (chosenPlace) {
      Object.assign(changes, chosenPlacePatch(chosenPlace));
    } else if (place.trim() !== stored.place) {
      changes.placeText = place.trim();
    }
    const names = splitNames(people);
    if (names.join(", ") !== stored.people) changes.people = names;
    if (caption.trim() !== stored.caption.trim()) changes.caption = caption.trim();
    return Object.keys(changes).length > 0 ? changes : null;
  }, [
    caption,
    chosenPlace,
    date,
    isDateErased,
    isDateTyped,
    isDateUnreadable,
    people,
    place,
    stored,
  ]);

  return {
    fields,
    /** Typing another place forgets the one that was chosen in the list. */
    setField: (field: keyof StoredFields, text: string) => {
      const value = text === stored[field] ? undefined : text;
      if (field !== "place") typeFields(paths, { [field]: value }, { isWholeList: true });
      else
        typeFields(paths, { place: value === undefined ? value : { query: value, chosen: null } });
    },
    choosePlace: (chosen: PlaceSuggestionDTO) =>
      typeFields(paths, { place: { query: chosen.label, chosen } }),
    typedDate,
    isDateUnreadable,
    patch,
    isEmpty: Object.keys(typed).length === 0,
    clear: () => forgetDraft(paths),
    /** Call it once the photo is saved. */
    markSaved: () => forgetDraft(paths, typed),
    /** The place that the person is looking for, or nothing when there is no need to search. */
    placeQuery: chosenPlace || place.trim() === stored.place ? "" : place,
  };
}

export type StoredPhotoDraft = ReturnType<typeof useStoredPhotoDraft>;
