import { useCallback, useEffect, useMemo, useRef } from "react";
import type { MediaMetadataDTO } from "../types/domain";
import { useChange, useScopedState } from "./useScopedState";

/** The chosen photos, with the clicks of the Finder and of Explorer. */
export function usePhotoSelection(
  items: MediaMetadataDTO[],
  visibleItems: MediaMetadataDTO[],
  /** The selection starts empty in each folder. */
  scopeKey: string,
) {
  const [selectedPaths, setSelectedPaths] = useScopedState<Set<string>>(scopeKey, () => new Set());
  /** Where a range chosen with Shift begins. */
  const anchorRef = useRef<number | null>(null);

  useEffect(() => {
    anchorRef.current = null;
  }, [scopeKey]);

  // Photos that left the folder leave the selection.
  useChange(items, () =>
    setSelectedPaths((current) => {
      if (current.size === 0) return current;
      const present = new Set(items.map((item) => item.filePath));
      const kept = Array.from(current).filter((path) => present.has(path));
      return kept.length === current.size ? current : new Set(kept);
    }),
  );

  const selectOnly = useCallback(
    (filePath: string) => setSelectedPaths(new Set([filePath])),
    [setSelectedPaths],
  );

  const setSelected = useCallback(
    (paths: string[], isSelected: boolean) => {
      setSelectedPaths((current) => {
        const next = new Set(current);
        for (const path of paths) {
          if (isSelected) next.add(path);
          else next.delete(path);
        }
        return next;
      });
    },
    [setSelectedPaths],
  );

  const click = (index: number, filePath: string, event: React.MouseEvent) => {
    const anchor = anchorRef.current;
    if (event.shiftKey && anchor !== null) {
      const range = visibleItems.slice(Math.min(anchor, index), Math.max(anchor, index) + 1);
      return setSelected(
        range.map((item) => item.filePath),
        true,
      );
    }
    anchorRef.current = index;
    if (event.metaKey || event.ctrlKey) setSelected([filePath], !selectedPaths.has(filePath));
    else selectOnly(filePath);
  };

  const selectedItems = useMemo(
    () => items.filter((item) => selectedPaths.has(item.filePath)),
    [items, selectedPaths],
  );

  return {
    selectedPaths,
    selectedItems,
    single: selectedItems.length === 1 ? selectedItems[0] : null,
    isAllVisible:
      visibleItems.length > 0 && visibleItems.every((item) => selectedPaths.has(item.filePath)),
    click,
    setSelected,
    selectOnly,
    /** Chooses one photo, where the next range begins. */
    moveTo: (item: MediaMetadataDTO) => {
      selectOnly(item.filePath);
      anchorRef.current = visibleItems.indexOf(item);
    },
    selectAllVisible: () => setSelectedPaths(new Set(visibleItems.map((item) => item.filePath))),
    clear: () => setSelectedPaths(new Set()),
  };
}

export type PhotoSelection = ReturnType<typeof usePhotoSelection>;
