import { useMemo } from "react";
import type { MediaMetadataDTO } from "../types/domain";
import { photoPeople, uniqueNames } from "../utils/photoFields";
import { useFollowedAnswer } from "./useFollowedAnswer";

/** The names to propose: those of the open folder, then those of the other watched folders. */
export function useKnownPeople(items: MediaMetadataDTO[], isReading: boolean): string[] {
  const { answer: everyone } = useFollowedAnswer(
    "getKnownPeople",
    {},
    // Without it, the names of this folder are still proposed.
    // The details of a large folder arrive in many parts: one question after them is enough.
    { scope: "", change: isReading ? null : items, onError: () => {} },
  );
  return useMemo(() => {
    const own = uniqueNames(items.flatMap(photoPeople)).sort((a, b) => a.localeCompare(b));
    return uniqueNames([...own, ...(everyone ?? [])]);
  }, [everyone, items]);
}
