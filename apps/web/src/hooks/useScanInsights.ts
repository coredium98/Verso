import { useCallback, useState } from "react";
import { versoBridge } from "../bridge/client";
import type {
  DuplicateScanGroupDTO,
  FolderScanAnalysisDTO,
  MediaMetadataDTO,
  PhotoScanInsightDTO,
} from "../types/domain";
import { useFolderFindings, type FolderFindingsOptions } from "./useFolderFindings";
import { useScopedState } from "./useScopedState";

export type ScanInsights = Record<string, PhotoScanInsightDTO>;
export type ScanSuggestionKind = "ocr_date" | "ocr_story" | "rotation";

/** What a refused suggestion leaves in the result of the analysis. */
const REFUSED: Record<ScanSuggestionKind, Partial<PhotoScanInsightDTO>> = {
  ocr_date: { suggestedDateISO: null, suggestedDateRaw: null },
  ocr_story: { suggestedStoryText: null },
  rotation: { suggestedRotationDeg: 0 },
};

function readScans(folder: { ruleID: string; relativeSubfolderPath: string | null }) {
  return versoBridge.invoke("analyzeFolderScans", { ...folder, forceIndex: false });
}

/** What the analysis already found in the photos of a folder. */
export function useScanInsights(folder: FolderFindingsOptions) {
  const { ruleID, relativeSubfolderPath } = folder;
  const scopeKey = `${ruleID}::${relativeSubfolderPath ?? ""}`;
  const [insights, setInsights] = useScopedState<ScanInsights>(scopeKey, {});
  const [duplicateGroups, setDuplicateGroups] = useScopedState<DuplicateScanGroupDTO[]>(
    scopeKey,
    [],
  );
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(new Set());

  const show = useCallback(
    (found: FolderScanAnalysisDTO) => {
      setInsights(found.insights);
      setDuplicateGroups(found.duplicateGroups);
      setDismissedKeys((known) => new Set([...known, ...found.dismissedKeys]));
    },
    [setDuplicateGroups, setInsights],
  );
  const refresh = useFolderFindings(folder, readScans, show);

  /** Hides suggestions, also the next time the app opens. */
  const dismiss = useCallback((keys: string[]) => {
    setDismissedKeys((known) => new Set([...known, ...keys]));
    void versoBridge.invoke("dismissAISuggestions", { keys }).catch(() => {});
  }, []);

  const dismissScanSuggestion = useCallback(
    (filePath: string, kind: ScanSuggestionKind) => {
      setInsights((current) => {
        const insight = current[filePath];
        return insight ? { ...current, [filePath]: { ...insight, ...REFUSED[kind] } } : current;
      });
      dismiss([`${kind}:${filePath}`]);
    },
    [dismiss, setInsights],
  );

  /** These photos were turned: they need no rotation any more. */
  const forgetRotations = useCallback(
    (rotated: MediaMetadataDTO[]) => {
      setInsights((current) => {
        const next = { ...current };
        for (const { filePath } of rotated) {
          if (next[filePath]) next[filePath] = { ...next[filePath], suggestedRotationDeg: 0 };
        }
        return next;
      });
    },
    [setInsights],
  );

  return {
    insights,
    refresh,
    duplicateGroups,
    dismissedKeys,
    dismiss,
    dismissScanSuggestion,
    forgetRotations,
  };
}

export type ScanFindings = ReturnType<typeof useScanInsights>;
