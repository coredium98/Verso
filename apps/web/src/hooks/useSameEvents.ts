import { useCallback, useMemo, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { EventGroupDTO, EventsDTO, KeyPhotoDTO, MediaMetadataDTO } from "../types/domain";
import { hasPhotoDate, hasPhotoPlace } from "../utils/photoFields";
import { useFolderFindings, type FolderFindingsOptions } from "./useFolderFindings";
import { useScopedState } from "./useScopedState";

export interface SameEvent extends Omit<EventGroupDTO, "filePaths"> {
  photos: MediaMetadataDTO[];
}

/** The photo that says the most about an event where nobody knows when, or where. */
export interface KeyPhoto {
  filePath: string;
  event: SameEvent;
  /** No photo of the event has a date. */
  missesDate: boolean;
  /** No photo of the event has a place. */
  missesPlace: boolean;
}

interface SameEventsOptions extends FolderFindingsOptions {
  dismissedKeys: Set<string>;
  dismiss: (keys: string[]) => void;
}

/** An event has more photos than two that look alike. The core uses the same number. */
const FEWEST_PHOTOS = 3;

const NOTHING: EventsDTO = { groups: [], unclearFolders: [], keyPhotos: [] };

/** Two rules can give a place to a photo. Refusing one refuses both. */
const placeDismissKey = (filePath: string) => `pred_place:${filePath}`;

const keyPhotoDismissKey = (filePath: string) => `key_photo:${filePath}`;

/** What is still asked about an event. An answer or an undo changes it. */
function questionOf({ event, missesDate, missesPlace }: KeyPhoto): string {
  return `${event.groupID}::${missesDate}::${missesPlace}`;
}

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
  const [{ groups, unclearFolders, keyPhotos: keys }, setFound] = useScopedState<EventsDTO>(
    scopeKey,
    NOTHING,
  );
  // A date or a place that is added to one photo can serve the others of its event.
  const knownCount = useMemo(
    () => items.filter(hasPhotoDate).length + items.filter(hasPhotoPlace).length,
    [items],
  );
  useFolderFindings(folder, readEvents, setFound, knownCount);
  /** Photos with an answer. A list that was asked for before the answer must not bring them back. */
  const [answered, setAnswered] = useState<Set<string>>(new Set());

  /** The key photo that has just received an answer: its event stays open until it is checked. */
  const [answering, setAnswering] = useScopedState<KeyPhotoDTO | null>(scopeKey, null);
  /** Questions that the person has already seen. */
  const [passed, setPassed] = useScopedState<string[]>(scopeKey, []);

  const byPath = useMemo(() => new Map(items.map((item) => [item.filePath, item])), [items]);
  const events = useMemo<SameEvent[]>(() => {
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
  }, [answered, byPath, dismissedKeys, groups]);

  const { keyPhotos, checked } = useMemo(() => {
    const read = ({ filePath, event: { filePaths, ...group } }: KeyPhotoDTO): KeyPhoto => {
      const photos = filePaths.flatMap((path) => byPath.get(path) ?? []);
      return {
        filePath,
        event: { ...group, photos },
        missesDate: !photos.some(hasPhotoDate),
        missesPlace: !photos.some(hasPhotoPlace),
      };
    };
    const isOpen = ({ event: { filePaths } }: KeyPhotoDTO) =>
      !filePaths.some((path) => answered.has(path) || dismissedKeys.has(keyPhotoDismissKey(path)));
    return {
      keyPhotos: keys
        .filter(isOpen)
        .map(read)
        .filter((key) => key.missesDate || key.missesPlace)
        .filter((key) => key.event.photos.length >= FEWEST_PHOTOS)
        .filter((key) => !passed.includes(questionOf(key))),
      checked: answering && read(answering),
    };
  }, [answered, answering, byPath, dismissedKeys, keys, passed]);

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

  /** The person dated or located a photo of this event: the others can now receive it. */
  const check = ({ filePath, event: { photos, ...group } }: KeyPhoto) =>
    setAnswering({
      filePath,
      event: { ...group, filePaths: photos.map((photo) => photo.filePath) },
    });

  /** The event was checked, or its window was closed. The same question is not asked again. */
  const pass = () => {
    if (checked) setPassed((known) => [...known, questionOf(checked)]);
    setAnswering(null);
  };

  /** Nobody can say when or where: this event is never asked about again. */
  const giveUp = ({ filePath }: KeyPhoto) => dismiss([keyPhotoDismissKey(filePath)]);

  return {
    events,
    unclearFolders,
    placedPaths,
    answer,
    hide,
    leaveWithoutPlace,
    key: { photos: keyPhotos, checked, check, pass, giveUp },
  };
}

export type SameEventsFound = ReturnType<typeof useSameEvents>;
