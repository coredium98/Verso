import { useState } from "react";
import { useFolderTodo } from "../hooks/useFolderTodo";
import { useTodoProgress } from "../hooks/useTodoProgress";
import type { MediaMetadataDTO } from "../types/domain";

const NO_LIVES = { birthYears: {}, deathYears: {} };

/** The real list of a folder, for one of its tools alone. `show` is what a window does after an edit. */
export function useTodoOfAlbum(ruleID: string, start: MediaMetadataDTO[]) {
  const [items, setItems] = useState(start);
  const found = useFolderTodo({
    ruleID,
    relativeSubfolderPath: null,
    items,
    streamingMetadata: false,
    lives: NO_LIVES,
    progress: useTodoProgress(ruleID),
    onError: (message) => {
      throw new Error(message);
    },
  });
  const show = (updated: MediaMetadataDTO[] = []) => {
    const byPath = new Map(updated.map((item) => [item.filePath, item]));
    setItems((current) => current.map((item) => byPath.get(item.filePath) ?? item));
  };
  return { ...found, show };
}
