import type { EventPlaceDTO, MediaMetadataDTO } from "../types/domain";
import { hasPhotoPlace, isLocalPhoto } from "../utils/photoFields";
import { useAIIndexRevision } from "./useAIIndexRevision";
import { PAUSE_BETWEEN_PHOTOS_MS, useAnswer } from "./useAnswer";

/**
 * The place that the other photos of their event give to these photos. `undefined` until the core
 * answers, and `null` when it has nothing to say.
 */
export function useEventPlace(photos: MediaMetadataDTO[]): EventPlaceDTO | null | undefined {
  const isWaiting =
    photos.length > 0 && photos.every((photo) => isLocalPhoto(photo) && !hasPhotoPlace(photo));
  const { answer } = useAnswer(
    "findEventPlace",
    isWaiting ? { filePaths: photos.map(({ filePath }) => filePath) } : null,
    { change: useAIIndexRevision(), pauseMs: PAUSE_BETWEEN_PHOTOS_MS },
  );
  return isWaiting ? answer : null;
}
