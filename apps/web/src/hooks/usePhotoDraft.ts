import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DraftPlaceDTO, MediaMetadataDTO, TypedFieldsDTO, UILanguage } from "../types/domain";
import {
  carryDraft,
  forgetDraft,
  isSameChoice,
  isWholeList,
  typeFields,
  useTypedFields,
} from "../utils/draftStorage";
import { buildPatch, draftPlaceLabel, NO_PLACE, splitNames } from "../utils/photoDraft";
import { useLatest } from "./useLatest";
import { useReadDate } from "./useReadDate";

/**
 * The form beside the chosen photos, before it is saved. Each text belongs to the photos it was
 * typed for: it waits there when the person chooses other photos, and never goes to those.
 * `items` are the photos of the folder.
 */
export function usePhotoDraft(language: UILanguage, paths: string[], items: MediaMetadataDTO[]) {
  /** The date and the place saved last, to use them again on other photos. */
  const [lastSaved, setLastSaved] = useState<{
    paths: string[];
    date: string;
    place: DraftPlaceDTO;
  } | null>(null);

  // Choosing one more photo, or one less, keeps the text on the screen. When a photo was renamed or
  // moved, the core does it.
  const previousRef = useRef(paths);
  const itemsRef = useLatest(items);
  useLayoutEffect(() => {
    const present = new Set(itemsRef.current.map((item) => item.filePath));
    const previous = previousRef.current;
    if (previous.every((path) => present.has(path)) && isSameChoice(previous, paths)) {
      carryDraft(previous, paths);
    }
    previousRef.current = paths;
  }, [itemsRef, paths]);

  const fields = useTypedFields(paths);
  const { date = "", place = NO_PLACE, people = "", caption = "" } = fields;
  const typedDate = useReadDate(date, language);
  // Saving the rest would lose this text.
  const isDateUnreadable = date.trim().length > 0 && typedDate === null;
  // The large view can erase the caption of a photo. This form only leaves it as it is.
  const erasesCaption = fields.caption === "";
  // It can also take people away, when they were typed there.
  const replacesPeople = isWholeList(paths, fields.people);
  const patch = useMemo(() => {
    if (isDateUnreadable) return null;
    const changes = buildPatch({ date, place, people: replacesPeople ? "" : people, caption });
    if (!erasesCaption && !replacesPeople) return changes;
    return {
      ...changes,
      ...(erasesCaption && { caption: "" }),
      ...(replacesPeople && { people: splitNames(people) }),
    };
  }, [caption, date, erasesCaption, isDateUnreadable, people, place, replacesPeople]);
  const setDate = (value: string) => typeFields(paths, { date: value || undefined });
  const setPlace = (value: DraftPlaceDTO) =>
    typeFields(paths, { place: value.query || value.chosen ? value : undefined });

  return {
    date,
    setDate,
    typedDate,
    isDateUnreadable,
    place,
    setPlace,
    people,
    setPeople: (value: string) => typeFields(paths, { people: value || undefined }),
    caption,
    setCaption: (value: string) => typeFields(paths, { caption: value || undefined }),
    patch,
    /** Which details the person filled, for the button that writes them. */
    filled: Object.keys(fields) as (keyof TypedFieldsDTO)[],
    isEmpty: Object.keys(fields).length === 0,
    clear: () => forgetDraft(paths),
    /**
     * Call it when a save starts: the next photo can be there before it ends. One photo saves its
     * date and its place apart, so they add up.
     */
    markSaving: () => {
      const hasPlace = draftPlaceLabel(place) !== "";
      if (!date.trim() && !hasPlace) return;
      setLastSaved((last) => {
        const before = last && last.paths.join("\n") === paths.join("\n") ? last : null;
        return {
          paths,
          date: date.trim() ? date : (before?.date ?? ""),
          place: hasPlace ? place : (before?.place ?? NO_PLACE),
        };
      });
    },
    /** Call it once these photos are saved. */
    markSaved: () => forgetDraft(paths, fields),
    reuseLastSaved: lastSaved
      ? () => {
          if (lastSaved.date) setDate(lastSaved.date);
          if (draftPlaceLabel(lastSaved.place)) setPlace(lastSaved.place);
        }
      : null,
  };
}

export type PhotoDraft = ReturnType<typeof usePhotoDraft>;
