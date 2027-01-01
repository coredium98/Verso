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
    void versoBridge
      .invoke("dismissAISuggestions", { keys })
      .catch(() => {})
      // The core knows it now: a new set asks what comes instead.
      .then(() => setDismissedKeys((known) => new Set(known)));
  }, []);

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
    forgetRotations,
  };
}

export type ScanFindings = ReturnType<typeof useScanInsights>;
