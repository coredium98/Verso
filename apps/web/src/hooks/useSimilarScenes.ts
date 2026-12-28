import { useCallback } from "react";
import { versoBridge } from "../bridge/client";
import type { MediaMetadataPatchDTO, SimilarPhotoMatchDTO } from "../types/domain";
import { useScopedState } from "./useScopedState";

export interface SimilarScenes {
  matches: SimilarPhotoMatchDTO[];
  /** The date and the place to copy. */
  patch: MediaMetadataPatchDTO;
  label: string;
}

/** After a save: photos of the same scene that miss the same date or place. */
export function useSimilarScenes(ruleID: string, relativeSubfolderPath: string | null) {
  const [scenes, setScenes] = useScopedState<SimilarScenes | null>(
    `${ruleID}::${relativeSubfolderPath ?? ""}`,
    null,
  );

  const lookFor = useCallback(
    async (savedPaths: Set<string>, saved: MediaMetadataPatchDTO, label: string) => {
      const [anchorFilePath] = savedPaths;
      const { exifDateString, iptcDateString, gps, city, state, country, sublocation } = saved;
      const patch: MediaMetadataPatchDTO = {
        ...(exifDateString && { exifDateString, iptcDateString }),
        ...(gps && { gps }),
        ...(city && { city }),
        ...(state && { state }),
        ...(country && { country }),
        ...(sublocation && { sublocation }),
      };
      const hasDate = Boolean(exifDateString);
      const hasPlace = Boolean(gps || city || sublocation);
      if (!anchorFilePath || (!hasDate && !hasPlace)) return;
      try {
        const found = await versoBridge.invoke("findVisuallySimilarPhotos", {
          ruleID,
          anchorFilePath,
          relativeSubfolderPath,
          maxResults: 24,
          minSimilarityPct: 74,
        });
        const matches = found.matches.filter(
          (match) =>
            !savedPaths.has(match.filePath) &&
            ((hasDate && !match.hasDate) || (hasPlace && !match.hasPlace)),
        );
        setScenes(matches.length > 0 ? { matches, patch, label } : null);
      } catch {
        // The save itself worked: without an answer there is nothing more to offer.
      }
    },
    [relativeSubfolderPath, ruleID, setScenes],
  );

  return { scenes, lookFor, dismiss: () => setScenes(null) };
}
