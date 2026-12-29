import { useCallback, useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { DateEstimateDTO, MediaMetadataDTO } from "../types/domain";
import { hasPhotoDate, isLocalPhoto } from "../utils/photoFields";
import type { RunCommand } from "./usePhotoFiles";
import { useAIIndexRevision } from "./useAIIndexRevision";
import { useScopedState } from "./useScopedState";

/** Moving quickly from photo to photo asks for nothing. */
const PAUSE_BEFORE_ESTIMATE_MS = 200;

/** When an undated photo was probably taken, with the photos that say so. Nothing is written. */
export function useDateEstimate(
  photo: MediaMetadataDTO | null,
  dismissedKeys: Set<string>,
  runCommand: RunCommand,
) {
  const filePath = photo && isLocalPhoto(photo) && !hasPhotoDate(photo) ? photo.filePath : null;
  const isRefused = filePath !== null && dismissedKeys.has(estimateDismissKey(filePath));
  const revision = useAIIndexRevision();
  const [estimate, setEstimate] = useScopedState<DateEstimateDTO | null>(filePath, null);
  const [birthChanges, setBirthChanges] = useState(0);
  // Naming someone in the photo adds a clue.
  const version = `${revision}::${birthChanges}::${photo?.modifiedAtUnixMs ?? 0}`;

  useEffect(() => {
    if (!filePath || isRefused) return;
    let isWanted = true;
    const timer = window.setTimeout(() => {
      versoBridge
        .invoke("estimatePhotoDate", { filePath })
        .then((found) => {
          if (isWanted) setEstimate(found);
        })
        // The person can still write a date.
        .catch(() => {});
    }, PAUSE_BEFORE_ESTIMATE_MS);
    return () => {
      isWanted = false;
      window.clearTimeout(timer);
    };
  }, [filePath, isRefused, setEstimate, version]);

  const setBirthYear = useCallback(
    async (name: string, year: number | null) => {
      await runCommand("setBirthYear", { name, year });
      setBirthChanges((count) => count + 1);
    },
    [runCommand],
  );

  return { estimate: isRefused ? null : estimate, setBirthYear };
}

export type PhotoDateEstimate = ReturnType<typeof useDateEstimate>;

export function estimateDismissKey(filePath: string): string {
  return `pred_era:${filePath}`;
}
