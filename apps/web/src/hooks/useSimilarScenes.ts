import { useCallback, useRef } from "react";
import { versoBridge } from "../bridge/client";
import type { MediaMetadataPatchDTO, SimilarPhotoMatchDTO } from "../types/domain";
import { placePatch } from "../utils/photoEdits";
import { useLatest } from "./useLatest";
import { useScopedState } from "./useScopedState";

export interface SimilarScenes {
  matches: SimilarPhotoMatchDTO[];
  /** What to write: each photo only receives what it misses. */
  edits: Array<{ filePaths: string[]; patch: MediaMetadataPatchDTO }>;
  label: string;
}

/** The photos that miss the date and the place, then only one of them. */
function editsFor(
  matches: SimilarPhotoMatchDTO[],
  date: MediaMetadataPatchDTO | null,
  place: MediaMetadataPatchDTO | null,
): SimilarScenes["edits"] {
  const missing = (wantsDate: boolean, wantsPlace: boolean) => ({
    filePaths: matches
      .filter(
        (match) =>
          (date !== null && !match.hasDate) === wantsDate &&
          (place !== null && !match.hasPlace) === wantsPlace,
      )
      .map(({ filePath }) => filePath),
    patch: { ...(wantsDate && date), ...(wantsPlace && place) },
  });
  return [missing(true, true), missing(true, false), missing(false, true)].filter(
    ({ filePaths }) => filePaths.length > 0,
  );
}

/** After a save: photos of the same scene that miss the same date or place. */
export function useSimilarScenes(ruleID: string, relativeSubfolderPath: string | null) {
  const scope = `${ruleID}::${relativeSubfolderPath ?? ""}`;
  const [scenes, setScenes] = useScopedState<SimilarScenes | null>(scope, null);
  const latestScope = useLatest(scope);
  /** Only the answer about the last save is shown, and only in its folder. */
  const searchRef = useRef(0);

  const lookFor = useCallback(
    async (savedPaths: Set<string>, saved: MediaMetadataPatchDTO, label: string) => {
      const [anchorFilePath] = savedPaths;
      const { dateText, gps, city, sublocation } = saved;
      const date = dateText ? { dateText } : null;
      const place = gps || city || sublocation ? placePatch(saved) : null;
      const search = ++searchRef.current;
      if (!anchorFilePath || (!date && !place)) return;
      try {
        const found = await versoBridge.invoke("findVisuallySimilarPhotos", {
          ruleID,
          anchorFilePath,
          relativeSubfolderPath,
          maxResults: 24,
          minSimilarityPct: 74,
        });
        if (search !== searchRef.current || latestScope.current !== scope) return;
        const others = found.matches.filter(({ filePath }) => !savedPaths.has(filePath));
        const edits = editsFor(others, date, place);
        const offered = new Set(edits.flatMap(({ filePaths }) => filePaths));
        const matches = others.filter(({ filePath }) => offered.has(filePath));
        setScenes(matches.length > 0 ? { matches, edits, label } : null);
      } catch {
        // The save itself worked: without an answer there is nothing more to offer.
      }
    },
    [latestScope, relativeSubfolderPath, ruleID, scope, setScenes],
  );

  return {
    scenes,
    lookFor,
    close: () => setScenes(null),
    /** The next save does not offer these photos again. */
    dismiss: () => {
      const keys = scenes?.matches.map(({ filePath }) => `similar_scene:${filePath}`) ?? [];
      setScenes(null);
      void versoBridge.invoke("dismissAISuggestions", { keys }).catch(() => {});
    },
  };
}
