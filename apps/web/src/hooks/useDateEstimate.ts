import { useCallback, useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { BirthProposalDTO, DateEstimateDTO, MediaMetadataDTO } from "../types/domain";
import { hasPhotoDate, isLocalPhoto } from "../utils/photoFields";
import type { RunCommand } from "./usePhotoFiles";
import { useAIIndexRevision } from "./useAIIndexRevision";
import { useLatest } from "./useLatest";
import { useScopedState } from "./useScopedState";

/** Moving quickly from photo to photo asks for nothing. */
const PAUSE_BEFORE_ESTIMATE_MS = 200;

const NO_BIRTHS: BirthProposalDTO[] = [];

export type SaveLifeYear = (
  command: "setBirthYear" | "setDeathYear",
  name: string,
  year: number | null,
) => Promise<void>;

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
  const [births, setBirths] = useScopedState<BirthProposalDTO[]>(filePath, NO_BIRTHS);
  const [lifeChanges, setLifeChanges] = useState(0);
  const latestRunCommand = useLatest(runCommand);
  // Naming someone in the photo adds a clue.
  const version = `${revision}::${lifeChanges}::${photo?.modifiedAtUnixMs ?? 0}`;

  useEffect(() => {
    if (!filePath || isRefused) return;
    let isWanted = true;
    const timer = window.setTimeout(() => {
      versoBridge
        .invoke("estimatePhotoDate", { filePath })
        .then(async (found) => {
          if (!isWanted) return;
          setEstimate(found);
          const names = (found?.people ?? [])
            .filter(({ birthYear }) => birthYear === null)
            .map(({ name }) => name);
          if (names.length === 0) return;
          const { people, taken } = await versoBridge.invoke("findBirthYears", { names });
          if (!isWanted) return;
          setBirths(people);
          if (taken.length === 0) return;
          // The contacts just gave a year: it makes the estimate better.
          await latestRunCommand.current("getSnapshot");
          setLifeChanges((count) => count + 1);
        })
        // The person can still write a date.
        .catch(() => {});
    }, PAUSE_BEFORE_ESTIMATE_MS);
    return () => {
      isWanted = false;
      window.clearTimeout(timer);
    };
  }, [filePath, isRefused, latestRunCommand, setBirths, setEstimate, version]);

  const setLifeYear: SaveLifeYear = useCallback(
    async (command, name, year) => {
      await runCommand(command, { name, year });
      setLifeChanges((count) => count + 1);
    },
    [runCommand],
  );

  return { estimate: isRefused ? null : estimate, births, setLifeYear };
}

export type PhotoDateEstimate = ReturnType<typeof useDateEstimate>;

export function estimateDismissKey(filePath: string): string {
  return `pred_era:${filePath}`;
}
