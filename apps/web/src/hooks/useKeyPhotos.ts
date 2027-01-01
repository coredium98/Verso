import { useMemo } from "react";
import { pathsOf, type KeyPhoto } from "../utils/folderTodo";
import { useScopedState } from "./useScopedState";

/** What is still asked about an event. An answer or an undo changes it. */
function questionOf({ event, missesDate, missesPlace }: KeyPhoto): string {
  return `${event.groupID}::${missesDate}::${missesPlace}`;
}

const NONE: KeyPhoto[] = [];

/** The photos to date or to locate first. Each answer opens the event of its photo. */
export function useKeyPhotos(scope: string, found: KeyPhoto[] = NONE) {
  /** The photo that has just received an answer: its event stays open until it is checked. */
  const [checked, setChecked] = useScopedState<KeyPhoto | null>(scope, null);
  /** Questions that the person has already seen. */
  const [passed, setPassed] = useScopedState<string[]>(scope, []);
  const photos = useMemo(
    () => found.filter((key) => !passed.includes(questionOf(key))),
    [found, passed],
  );
  const inEvents = photos.flatMap(({ event }) => pathsOf(event.photos));
  return {
    photos,
    photoCount: new Set(inEvents).size,
    checked,
    /** The person dated or located a photo of this event: the others can now receive it. */
    check: setChecked,
    /** The event was checked, or its window was closed. The same question is not asked again. */
    pass: () => {
      if (checked) setPassed((known) => [...known, questionOf(checked)]);
      setChecked(null);
    },
  };
}

export type KeyPhotosFound = ReturnType<typeof useKeyPhotos>;
