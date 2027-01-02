import { useMemo } from "react";
import type { MediaMetadataDTO, PhotoViewDTO, PhotoViewPayload } from "../types/domain";
import { useFollowedAnswer } from "./useFollowedAnswer";

const NO_PHOTO: PhotoViewDTO = {
  sections: [],
  counts: { all: 0, missingDate: 0, missingPlace: 0, incomplete: 0, favorites: 0 },
  suggestions: [],
};

/**
 * The photos of a folder that the search, the filter and the order leave on the screen. The shared
 * core decides. Nothing is asked without a request: the Mac app has its own screen for the photos.
 */
export function useShownPhotos(
  items: MediaMetadataDTO[],
  request: PhotoViewPayload | null,
  onError: (error: unknown) => void,
  /** Asks again when this is another one. A date can become right without a change in the photo. */
  change: unknown,
) {
  const part = [request?.ruleID, request?.relativeSubfolderPath, request?.slice, request?.among];
  const { answer: view, answered } = useFollowedAnswer("viewPhotos", request, {
    scope: JSON.stringify(part),
    change,
    onError,
  });
  const sections = useMemo(() => {
    const byPath = new Map(items.map((item) => [item.filePath, item]));
    return (view ?? NO_PHOTO).sections
      .map(({ folder, filePaths }) => ({
        folder,
        photos: filePaths.flatMap((path) => byPath.get(path) ?? []),
      }))
      .filter(({ photos }) => photos.length > 0);
  }, [items, view]);
  const visibleItems = useMemo(() => sections.flatMap(({ photos }) => photos), [sections]);
  const { counts, suggestions } = view ?? NO_PHOTO;
  /** Another value when the search, the filter or the order on the screen is another one. */
  const viewKey = answered;
  return { sections, visibleItems, counts, suggestions, viewKey, isReady: view !== null };
}
