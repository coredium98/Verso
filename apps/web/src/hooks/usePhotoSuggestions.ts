import { useMemo } from "react";
import type { Lives, MediaMetadataDTO, PhotoSuggestionsDTO } from "../types/domain";
import { useAIIndexRevision } from "./useAIIndexRevision";
import { PAUSE_BETWEEN_PHOTOS_MS, useAnswer } from "./useAnswer";

interface PhotoSuggestionsOptions {
  ruleID: string;
  relativeSubfolderPath: string | null;
  selectedItems: MediaMetadataDTO[];
  /** Another photo of the folder, or a refused suggestion, changes what the core proposes. */
  items: MediaMetadataDTO[];
  dismissedKeys: Set<string>;
  lives: Lives;
}

const NOTHING: PhotoSuggestionsDTO = {
  date: null,
  textOnBack: null,
  caption: null,
  rotation: null,
  dateProblem: null,
  dateProblemKey: null,
  neighborDate: null,
  neighborPlace: null,
  faces: [],
};

/** What could fill the empty fields of the selected photos. The person always checks it first. */
export function usePhotoSuggestions({
  ruleID,
  relativeSubfolderPath,
  selectedItems,
  items,
  dismissedKeys,
  lives,
}: PhotoSuggestionsOptions): PhotoSuggestionsDTO {
  const revision = useAIIndexRevision();
  const filePaths = selectedItems.map(({ filePath }) => filePath);
  const { answer } = useAnswer(
    "suggestPhotoDetails",
    filePaths.length > 0 ? { ruleID, relativeSubfolderPath, filePaths } : null,
    {
      change: useMemo(
        () => [items, revision, dismissedKeys, lives],
        [dismissedKeys, items, lives, revision],
      ),
      pauseMs: PAUSE_BETWEEN_PHOTOS_MS,
    },
  );
  return useMemo(() => {
    const found = answer ?? NOTHING;
    /** A refused suggestion leaves at once. */
    const open = <T extends { dismissKey: string }>(suggestion: T | null) =>
      suggestion && !dismissedKeys.has(suggestion.dismissKey) ? suggestion : null;
    return {
      ...found,
      dateProblem: dismissedKeys.has(found.dateProblemKey ?? "") ? null : found.dateProblem,
      date: open(found.date),
      textOnBack: open(found.textOnBack),
      caption: open(found.caption),
      rotation: open(found.rotation),
    };
  }, [answer, dismissedKeys]);
}
