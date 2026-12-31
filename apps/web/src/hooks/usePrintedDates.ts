import { useMemo } from "react";
import { versoBridge } from "../bridge/client";
import type { MediaMetadataDTO, PrintedDatesFolderDTO, PrintedDayDTO } from "../types/domain";
import type { PrintedDatesPolicy } from "../utils/aiPredictions";
import { hasPhotoDate } from "../utils/photoFields";
import { useFolderFindings, type FolderFindingsOptions } from "./useFolderFindings";
import { useScopedState } from "./useScopedState";

export interface PrintedDay extends Omit<PrintedDayDTO, "filePaths"> {
  photos: MediaMetadataDTO[];
}

export interface PrintedDatesFolder extends Omit<PrintedDatesFolderDTO, "days"> {
  days: PrintedDay[];
}

interface PrintedDatesOptions extends FolderFindingsOptions {
  dismissedKeys: Set<string>;
}

function readPrintedDates(folder: { ruleID: string; relativeSubfolderPath: string | null }) {
  return versoBridge.invoke("findPrintedDates", folder);
}

/** The printed dates of each folder, which the person trusts or not, all together. */
export function usePrintedDates({ dismissedKeys, ...folder }: PrintedDatesOptions) {
  const { ruleID, relativeSubfolderPath, items } = folder;
  const scopeKey = `${ruleID}::${relativeSubfolderPath ?? ""}`;
  /** `null` until they are read. */
  const [found, setFound] = useScopedState<PrintedDatesFolderDTO[] | null>(scopeKey, null);
  // A date that is written, or taken back by an undo, changes what is left to propose.
  const datedCount = useMemo(() => items.filter(hasPhotoDate).length, [items]);
  const refresh = useFolderFindings(folder, readPrintedDates, setFound, datedCount);

  const folders = useMemo<PrintedDatesFolder[]>(() => {
    const byPath = new Map(items.map((item) => [item.filePath, item]));
    const isWaiting = (item: MediaMetadataDTO) =>
      !hasPhotoDate(item) && !dismissedKeys.has(`ocr_date:${item.filePath}`);
    return (found ?? [])
      .map((printed) => ({
        ...printed,
        days: printed.days
          .map(({ filePaths, ...day }) => ({
            ...day,
            photos: filePaths.flatMap((path) => byPath.get(path) ?? []).filter(isWaiting),
          }))
          .filter(({ photos }) => photos.length > 0),
      }))
      .filter(({ trust, days }) => trust === "no" || days.length > 0);
  }, [dismissedKeys, found, items]);

  const policy = useMemo<PrintedDatesPolicy>(() => {
    const pathsOf = (isOneByOne: boolean) =>
      folders
        .filter(({ trust }) => (trust === "oneByOne") === isOneByOne)
        .flatMap(({ days }) => days.flatMap(({ photos }) => photos.map((item) => item.filePath)));
    return {
      withFolder: found && new Set(pathsOf(false)),
      oneByOne: new Set(pathsOf(true)),
    };
  }, [folders, found]);

  return { folders, policy, refresh };
}
