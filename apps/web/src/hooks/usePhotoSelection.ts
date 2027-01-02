import { useCallback, useEffect, useMemo, useRef } from "react";
import type { MediaMetadataDTO } from "../types/domain";
import { followPaths } from "../utils/fileMoves";
import { useChange, useScopedState } from "./useScopedState";

/** The chosen photos, with the clicks of Explorer. */
export function usePhotoSelection(
  items: MediaMetadataDTO[],
  visibleItems: MediaMetadataDTO[],
  /** The selection starts empty in each folder. */
  scopeKey: string,
  /** Changes with the search and the filter. */
  viewKey: string | null,
) {
  const [selectedPaths, setSelectedPaths] = useScopedState<Set<string>>(scopeKey, () => new Set());
  /** The photo where the arrows of the keyboard are. */
  const [cursorPath, setCursorPath] = useScopedState<string | null>(scopeKey, null);
  /** The photo where a range chosen with Shift begins. */
  const anchorRef = useRef<string | null>(null);

  useEffect(() => {
    anchorRef.current = null;
  }, [scopeKey]);

  const keepOnly = (photos: MediaMetadataDTO[]) => {
    const present = photos.map((item) => item.filePath);
    setSelectedPaths((current) => {
      if (current.size === 0) return current;
      const kept = followPaths(current, present).filter((path) => path !== undefined);
      const isSame = kept.length === current.size && kept.every((path) => current.has(path));
      return isSame ? current : new Set(kept);
    });
    setCursorPath((current) => current && (followPaths([current], present)[0] ?? current));
  };
  // Photos that left the folder leave the selection. Those that were renamed stay in it.
  useChange(items, () => keepOnly(items));
  // Nothing is done to photos that another search or filter hides. One that leaves the filter
  // because of what was just saved stays chosen.
  useChange(viewKey, () => keepOnly(visibleItems));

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

  /** From the anchor to a photo, or `null` when the anchor is not shown anymore. */
  const rangeTo = (index: number): string[] | null => {
    const anchor = visibleItems.findIndex((item) => item.filePath === anchorRef.current);
    if (anchor === -1) return null;
    const range = visibleItems.slice(Math.min(anchor, index), Math.max(anchor, index) + 1);
    return range.map((item) => item.filePath);
  };

  const click = (index: number, filePath: string, event: React.MouseEvent) => {
    setCursorPath(filePath);
    const range = event.shiftKey ? rangeTo(index) : null;
    if (range) return setSelected(range, true);
    anchorRef.current = filePath;
    const isOnCheck = (event.target as Element).closest?.(".studio-tile-check");
    if (event.ctrlKey || isOnCheck) setSelected([filePath], !selectedPaths.has(filePath));
    else selectOnly(filePath);
  };

  /** Goes to a photo with the keyboard. With Shift, the photos on the way are chosen too. */
  const moveCursor = (index: number, extend: boolean) => {
    const item = visibleItems[index];
    if (!item) return;
    setCursorPath(item.filePath);
    const range = extend ? rangeTo(index) : null;
    if (range) return setSelectedPaths(new Set(range));
    anchorRef.current = item.filePath;
    selectOnly(item.filePath);
  };

  const cursorIndex = useMemo(() => {
    const isCursor = (item: MediaMetadataDTO) => item.filePath === cursorPath;
    const cursor =
      cursorPath && selectedPaths.has(cursorPath) ? visibleItems.findIndex(isCursor) : -1;
    return cursor !== -1
      ? cursor
      : visibleItems.findIndex((item) => selectedPaths.has(item.filePath));
  }, [cursorPath, selectedPaths, visibleItems]);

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
    /** `-1` without a selection. */
    cursorIndex,
    moveCursor,
    click,
    setSelected,
    selectOnly,
    selectPaths: (paths: string[]) => setSelectedPaths(new Set(paths)),
    /** Chooses one photo, where the next range begins. */
    moveTo: (item: MediaMetadataDTO) => {
      selectOnly(item.filePath);
      setCursorPath(item.filePath);
      anchorRef.current = item.filePath;
    },
    selectAllVisible: () => setSelectedPaths(new Set(visibleItems.map((item) => item.filePath))),
    clear: () => setSelectedPaths(new Set()),
  };
}

export type PhotoSelection = ReturnType<typeof usePhotoSelection>;
