import { useCallback, useMemo, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { EventGroupDTO, EventsDTO, MediaMetadataDTO } from "../types/domain";
import { placeDismissKey } from "../utils/aiPredictions";
import { hasPhotoPlace } from "../utils/photoFields";
import { useFolderFindings, type FolderFindingsOptions } from "./useFolderFindings";
import { useScopedState } from "./useScopedState";

export interface SameEvent extends Omit<EventGroupDTO, "filePaths"> {
  photos: MediaMetadataDTO[];
}

interface SameEventsOptions extends FolderFindingsOptions {
  dismissedKeys: Set<string>;
  dismiss: (keys: string[]) => void;
}

/** An event has more photos than two that look alike. The core uses the same number. */
const FEWEST_PHOTOS = 3;

const NOTHING: EventsDTO = { groups: [], unclearFolders: [] };

function readEvents(folder: { ruleID: string; relativeSubfolderPath: string | null }) {
  return versoBridge.invoke("findEvents", folder);
}

/**
 * Groups of photos of a folder that seem to come from the same event, and the confirmed events
 * where some photos can still receive a place.
 */
export function useSameEvents({ dismissedKeys, dismiss, ...folder }: SameEventsOptions) {
  const { ruleID, relativeSubfolderPath, items } = folder;
  const scopeKey = `${ruleID}::${relativeSubfolderPath ?? ""}`;
  const [{ groups, unclearFolders }, setFound] = useScopedState<EventsDTO>(scopeKey, NOTHING);
  // A place that is added to one photo can serve the others of its event.
  const locatedCount = useMemo(() => items.filter(hasPhotoPlace).length, [items]);
  useFolderFindings(folder, readEvents, setFound, locatedCount);
  /** Photos with an answer. A list that was asked for before the answer must not bring them back. */
  const [answered, setAnswered] = useState<Set<string>>(new Set());

  const events = useMemo<SameEvent[]>(() => {
    const byPath = new Map(items.map((item) => [item.filePath, item]));
    return groups
      .filter(({ isConfirmed, filePaths, place }) =>
        isConfirmed
          ? place?.missing.some((path) => !dismissedKeys.has(placeDismissKey(path)))
          : !filePaths.some((path) => answered.has(path)),
      )
      .map(({ filePaths, ...group }) => ({
        ...group,
        photos: filePaths.flatMap((path) => byPath.get(path) ?? []),
      }))
      .filter(({ isConfirmed, photos }) => isConfirmed || photos.length >= FEWEST_PHOTOS);
  }, [answered, dismissedKeys, groups, items]);

  /** The photos that can receive the place of their event: no other rule gives them one. */
  const placedPaths = useMemo(
    () => new Set(events.flatMap(({ place }) => place?.missing ?? [])),
    [events],
  );

  const hide = useCallback(
    (groupID: string) =>
      setFound((current) => ({
        ...current,
        groups: current.groups.filter((group) => group.groupID !== groupID),
      })),
    [setFound],
  );

  /** Keeps what the person said of these photos. They are not proposed as a group again. */
  const answer = useCallback(
    async (groupID: string, filePaths: string[], isSameEvent: boolean) => {
      setAnswered((known) => new Set([...known, ...filePaths]));
      hide(groupID);
      await versoBridge.invoke("answerEvent", { filePaths, isSameEvent });
    },
    [hide],
  );

  /** These photos stay without a place, unless the person gives them one. */
  const leaveWithoutPlace = useCallback(
    (filePaths: string[]) => {
      if (filePaths.length > 0) dismiss(filePaths.map(placeDismissKey));
    },
    [dismiss],
  );

  return { events, unclearFolders, placedPaths, answer, hide, leaveWithoutPlace };
}

export type SameEventsFound = ReturnType<typeof useSameEvents>;
