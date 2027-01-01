import { useMemo } from "react";
import type { Lives, MediaMetadataDTO, PhotoSuggestionsDTO } from "../types/domain";
import { PAUSE_BETWEEN_PHOTOS_MS, useAnswer } from "./useAnswer";
import type { ScanInsights } from "./useScanInsights";

interface PhotoSuggestionsOptions {
  ruleID: string;
  relativeSubfolderPath: string | null;
  selectedItems: MediaMetadataDTO[];
  /** Another photo of the folder, or a refused suggestion, changes what the core proposes. */
  items: MediaMetadataDTO[];
  insights: ScanInsights;
  dismissedKeys: Set<string>;
  lives: Lives;
}

const NOTHING: PhotoSuggestionsDTO = {
  date: null,
  textOnBack: null,
  caption: null,
  rotation: null,
  dateProblem: null,
  neighborDate: null,
  neighborPlace: null,
};

/** What could fill the empty fields of the selected photos. The person always checks it first. */
export function usePhotoSuggestions({
  ruleID,
  relativeSubfolderPath,
  selectedItems,
  items,
  insights,
  dismissedKeys,
  lives,
}: PhotoSuggestionsOptions): PhotoSuggestionsDTO {
  const filePaths = selectedItems.map(({ filePath }) => filePath);
  const { answer } = useAnswer(
    "suggestPhotoDetails",
    filePaths.length > 0 ? { ruleID, relativeSubfolderPath, filePaths } : null,
    {
      change: useMemo(
        () => [items, insights, dismissedKeys, lives],
        [dismissedKeys, insights, items, lives],
      ),
      pauseMs: PAUSE_BETWEEN_PHOTOS_MS,
    },
  );
  return useMemo(() => {
    const found = answer ?? NOTHING;
    /** A refused suggestion leaves at once. */
    const open = <T extends { dismissKey: string }>(suggestion: T | null) =>
      suggestion && !dismissedKeys.has(suggestion.dismissKey) ? suggestion : null;
    const rotation = open(found.rotation);
    return {
      ...found,
      date: open(found.date),
      textOnBack: open(found.textOnBack),
      caption: open(found.caption),
      // A photo that was just turned needs nothing any more.
      rotation: rotation && insights[rotation.filePath]?.suggestedRotationDeg ? rotation : null,
    };
  }, [answer, dismissedKeys, insights]);
}
