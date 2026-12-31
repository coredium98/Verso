import { useEffect, useMemo, useRef, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { MediaMetadataDTO } from "../types/domain";
import { useLatest } from "./useLatest";

/**
 * Follows the photos of the native screen of the Mac app. That screen shows and chooses them. The
 * interface describes them, and says when it chooses another one, such as the photo after a saved date.
 */
export function useNativePhotos(isActive: boolean, items: MediaMetadataDTO[]) {
  const [shownPaths, setShownPaths] = useState<string[]>([]);
  const shownItems = useMemo(() => {
    const byPath = new Map(items.map((item) => [item.filePath, item]));
    return shownPaths.flatMap((path) => byPath.get(path) ?? []);
  }, [items, shownPaths]);

  useEffect(() => {
    if (!isActive) return;
    const stop = versoBridge.onMenuAction((event) => {
      if (event.action === "showPhotos") setShownPaths(event.paths);
    });
    return () => {
      stop();
      void versoBridge.invoke("updateWindow", { followsPhotos: false, isPhotoOpen: false });
    };
  }, [isActive]);
  return shownItems;
}

/** Keeps the selection of the interface and the one of the native screen the same. */
export function useNativeSelection(
  isActive: boolean,
  selectedPaths: Set<string>,
  selectPaths: (paths: string[]) => void,
) {
  const knownRef = useRef(new Set<string>());
  const selectPathsRef = useLatest(selectPaths);

  useEffect(() => {
    if (!isActive) return;
    const stop = versoBridge.onMenuAction((event) => {
      if (event.action !== "selectPhotos") return;
      knownRef.current = new Set(event.paths);
      selectPathsRef.current(event.paths);
    });
    // The native screen answers with its photos, now that somebody listens.
    void versoBridge.invoke("updateWindow", { followsPhotos: true });
    return stop;
  }, [isActive, selectPathsRef]);

  useEffect(() => {
    const known = knownRef.current;
    const isSame =
      known.size === selectedPaths.size &&
      Array.from(selectedPaths).every((path) => known.has(path));
    if (!isActive || isSame) return;
    knownRef.current = selectedPaths;
    void versoBridge.invoke("updateWindow", { selectedPhotos: Array.from(selectedPaths) });
  }, [isActive, selectedPaths]);
}

/** Lets the Mac app say what happened: a line below its photos, or an alert when something failed. */
export function useNativeMessage(
  kind: "notice" | "error",
  message: string | null | undefined,
  dismiss: () => void,
) {
  const dismissRef = useLatest(dismiss);
  useEffect(() => {
    if (!message) return;
    void versoBridge.invoke("updateWindow", { [kind]: message });
    dismissRef.current();
  }, [kind, message, dismissRef]);
}
