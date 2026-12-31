import { useMemo } from "react";
import type { MediaMetadataDTO, UILanguage } from "../types/domain";
import { composeLocalPhotoCaption, predictDateForPhoto } from "../utils/aiPredictions";
import { hasPhotoCaption, hasPhotoDate } from "../utils/photoFields";
import { computeRollNeighborSuggestions } from "../utils/visualConcepts";
import type { ScanInsights } from "./useScanInsights";

interface PhotoSuggestionsOptions {
  selectedItems: MediaMetadataDTO[];
  folderItems: MediaMetadataDTO[];
  insights: ScanInsights;
  dismissedKeys: Set<string>;
  language: UILanguage;
}

/** What could fill the empty fields of the selected photos. The person always checks it first. */
export function usePhotoSuggestions({
  selectedItems,
  folderItems,
  insights,
  dismissedKeys,
  language,
}: PhotoSuggestionsOptions) {
  return useMemo(() => {
    /** The first answer for a photo that misses this field. */
    const first = <T>(
      isFilled: (item: MediaMetadataDTO) => boolean,
      suggest: (item: MediaMetadataDTO) => T | null,
    ): T | null => {
      for (const item of selectedItems) {
        const suggestion = isFilled(item) ? null : suggest(item);
        if (suggestion) return suggestion;
      }
      return null;
    };

    const printedDate = first(hasPhotoDate, ({ filePath }) => {
      const insight = insights[filePath];
      const { suggestedDateISO: iso, suggestedDateRaw, otherDateISO } = insight ?? {};
      return iso ? { filePath, iso, other: otherDateISO, printed: suggestedDateRaw ?? iso } : null;
    });
    const predictedDate = first(hasPhotoDate, (item) => {
      const insight = insights[item.filePath];
      const found = predictDateForPhoto(item, folderItems, insight, language, dismissedKeys);
      return found?.source === "ocr" ? null : found;
    });
    const textOnBack = first(hasPhotoCaption, ({ filePath }) => {
      const text = insights[filePath]?.suggestedStoryText;
      return text ? { filePath, text } : null;
    });

    const [single] = selectedItems.length === 1 ? selectedItems : [];
    const insight = single && insights[single.filePath];
    return {
      printedDate,
      predictedDate,
      textOnBack,
      caption:
        single && !hasPhotoCaption(single)
          ? composeLocalPhotoCaption(single, insight, language, dismissedKeys)
          : null,
      rotation:
        single && insight?.suggestedRotationDeg
          ? { filePath: single.filePath, degrees: insight.suggestedRotationDeg }
          : null,
      /** The photos just before and after on the same roll. */
      neighbor: computeRollNeighborSuggestions(selectedItems, folderItems),
    };
  }, [dismissedKeys, folderItems, insights, language, selectedItems]);
}

export type PhotoSuggestions = ReturnType<typeof usePhotoSuggestions>;
