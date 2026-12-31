import { useEffect } from "react";
import { versoBridge } from "../bridge/client";
import type { EventPlaceDTO, MediaMetadataDTO } from "../types/domain";
import { hasPhotoPlace, isLocalPhoto } from "../utils/photoFields";
import { useAIIndexRevision } from "./useAIIndexRevision";
import { useScopedState } from "./useScopedState";

/** Moving quickly from photo to photo asks for nothing. */
const PAUSE_MS = 200;

/** A path never holds a line break. */
const SEPARATOR = "\n";

/**
 * The place that the other photos of their event give to these photos. `undefined` until the core
 * answers, and `null` when it has nothing to say.
 */
export function useEventPlace(photos: MediaMetadataDTO[]): EventPlaceDTO | null | undefined {
  const isWaiting =
    photos.length > 0 && photos.every((photo) => isLocalPhoto(photo) && !hasPhotoPlace(photo));
  const paths = isWaiting ? photos.map(({ filePath }) => filePath).join(SEPARATOR) : "";
  const revision = useAIIndexRevision();
  const [place, setPlace] = useScopedState<EventPlaceDTO | null | undefined>(paths, undefined);
  useEffect(() => {
    if (!paths) return;
    let isWanted = true;
    const timer = window.setTimeout(() => {
      void versoBridge
        .invoke("findEventPlace", { filePaths: paths.split(SEPARATOR) })
        .catch(() => null)
        .then((found) => {
          if (isWanted) setPlace(found);
        });
    }, PAUSE_MS);
    return () => {
      isWanted = false;
      window.clearTimeout(timer);
    };
  }, [paths, revision, setPlace]);
  return paths ? place : null;
}
