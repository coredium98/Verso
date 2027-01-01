import { useEffect, useMemo, useRef, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { MediaMetadataDTO, PhotoViewDTO, PhotoViewPayload } from "../types/domain";
import { useLatest } from "./useLatest";

const NO_PHOTO: PhotoViewDTO = {
  sections: [],
  counts: { all: 0, missingDate: 0, missingPlace: 0, incomplete: 0, favorites: 0 },
  suggestions: [],
};

/**
 * The photos of a folder that the search, the filter and the order leave on the screen. The shared
 * core decides. It is asked again when the photos or the request change, once at a time. Nothing is
 * asked without a request: the Mac app has its own screen for the photos.
 */
export function useShownPhotos(
  items: MediaMetadataDTO[],
  request: PhotoViewPayload | null,
  onError: (error: unknown) => void,
) {
  const scopeKey = `${request?.ruleID}::${request?.relativeSubfolderPath ?? ""}`;
  const [answer, setAnswer] = useState<{ scopeKey: string; view: PhotoViewDTO } | null>(null);
  const latestRef = useLatest({ scopeKey, request, onError });
  const stateRef = useRef({ isAsking: false, isOutdated: false, isClosed: false });

  const requestKey = JSON.stringify(request);
  useEffect(() => {
    const state = stateRef.current;
    state.isClosed = false;
    state.isOutdated = true;
    const ask = async () => {
      if (state.isAsking) return;
      state.isAsking = true;
      while (state.isOutdated && !state.isClosed) {
        state.isOutdated = false;
        const { scopeKey, request, onError } = latestRef.current;
        if (!request) continue;
        try {
          const view = await versoBridge.invoke("viewPhotos", request);
          if (!state.isClosed) setAnswer({ scopeKey, view });
        } catch (error: unknown) {
          onError(error);
        }
      }
      state.isAsking = false;
    };
    void ask();
  }, [items, latestRef, requestKey]);
  useEffect(() => {
    const state = stateRef.current;
    return () => {
      state.isClosed = true;
    };
  }, []);

  // Another folder never shows the photos of the previous one.
  const view = answer?.scopeKey === scopeKey ? answer.view : null;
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
  return { sections, visibleItems, counts, suggestions, isReady: view !== null };
}
