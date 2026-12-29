import { useMemo, useState } from "react";
import type { UILanguage } from "../types/domain";
import { parseNaturalDate } from "../utils/dateParser";
import { buildPatch, draftPlaceLabel, NO_PLACE, type DraftPlace } from "../utils/photoDraft";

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
