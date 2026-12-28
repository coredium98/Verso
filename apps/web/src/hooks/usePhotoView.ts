import { useState } from "react";
import { readLayout, saveLayout } from "../utils/layoutStorage";
import { isPhotoSort, type PhotoSort } from "../utils/photoSort";

export const TILE_SIZE = { min: 100, max: 300, initial: 142 };

/** How the photos are sorted and how large they are, remembered for the next time. */
export function usePhotoView() {
  const [sort, setSort] = useState<PhotoSort>(() => {
    const saved = readLayout("photoSort");
    return isPhotoSort(saved) ? saved : "name";
  });
  const [tileSize, setTileSize] = useState(() => {
    const saved = Number(readLayout("tileSize"));
    return saved >= TILE_SIZE.min && saved <= TILE_SIZE.max ? saved : TILE_SIZE.initial;
  });
  return {
    sort,
    tileSize,
    changeSort: (next: PhotoSort) => {
      setSort(next);
      saveLayout("photoSort", next);
    },
    changeTileSize: (next: number) => {
      setTileSize(next);
      saveLayout("tileSize", next);
    },
  };
}

export type PhotoView = ReturnType<typeof usePhotoView>;
