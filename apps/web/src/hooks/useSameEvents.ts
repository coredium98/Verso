import { useCallback, useMemo } from "react";
import { versoBridge } from "../bridge/client";
import type { EventGroupDTO, MediaMetadataDTO } from "../types/domain";
import { useFolderFindings, type FolderFindingsOptions } from "./useFolderFindings";
import { useScopedState } from "./useScopedState";

export interface SameEvent extends Omit<EventGroupDTO, "filePaths"> {
  photos: MediaMetadataDTO[];
}

/** An event has more photos than two that look alike. The core uses the same number. */
const FEWEST_PHOTOS = 3;

function readEvents(folder: { ruleID: string; relativeSubfolderPath: string | null }) {
  return versoBridge.invoke("findEvents", folder);
}

/** Groups of photos of a folder that seem to come from the same event. */
export function useSameEvents(folder: FolderFindingsOptions) {
  const { ruleID, relativeSubfolderPath, items } = folder;
  const scopeKey = `${ruleID}::${relativeSubfolderPath ?? ""}`;
  const [groups, setGroups] = useScopedState<EventGroupDTO[]>(scopeKey, []);
  useFolderFindings(folder, readEvents, setGroups);

  const events = useMemo<SameEvent[]>(() => {
    const byPath = new Map(items.map((item) => [item.filePath, item]));
    return groups
      .map(({ filePaths, ...group }) => ({
        ...group,
        photos: filePaths.flatMap((path) => byPath.get(path) ?? []),
      }))
      .filter(({ photos }) => photos.length >= FEWEST_PHOTOS);
  }, [groups, items]);

  /** The person answered: these photos are not proposed again. */
  const settle = useCallback(
    async (groupID: string, filePaths: string[]) => {
      setGroups((current) => current.filter((group) => group.groupID !== groupID));
      const keys = filePaths.map((path) => `event:${path}`);
      await versoBridge.invoke("dismissAISuggestions", { keys });
    },
    [setGroups],
  );

  return { events, settle };
}
