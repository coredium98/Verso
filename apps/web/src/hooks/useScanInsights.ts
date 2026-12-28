import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { DuplicateScanGroupDTO, MediaMetadataDTO, PhotoScanInsightDTO } from "../types/domain";
import { isLocalPhoto } from "../utils/photoFields";
import { useAIIndexRevision } from "./useAIIndexRevision";
import { useScopedState } from "./useScopedState";

export type ScanInsights = Record<string, PhotoScanInsightDTO>;
export type ScanSuggestionKind = "ocr_date" | "ocr_story" | "rotation";

interface ScanInsightsOptions {
  ruleID: string;
  relativeSubfolderPath: string | null;
  items: MediaMetadataDTO[];
  streamingMetadata: boolean;
}

/** What a refused suggestion leaves in the result of the analysis. */
const REFUSED: Record<ScanSuggestionKind, Partial<PhotoScanInsightDTO>> = {
  ocr_date: { suggestedDateISO: null, suggestedDateRaw: null },
  ocr_story: { suggestedStoryText: null },
  rotation: { suggestedRotationDeg: 0 },
};

/**
 * What the analysis already found in the photos of a folder. It is read once per folder, then when
 * files arrive or leave, and each time a pass of the analysis ends. An empty answer is an answer, not a reason to ask again.
 */
export function useScanInsights({
  ruleID,
  relativeSubfolderPath,
  items,
  streamingMetadata,
}: ScanInsightsOptions) {
  const revision = useAIIndexRevision();
  const scopeKey = `${ruleID}::${relativeSubfolderPath ?? ""}`;
  const [insights, setInsights] = useScopedState<ScanInsights>(scopeKey, {});
  const [duplicateGroups, setDuplicateGroups] = useScopedState<DuplicateScanGroupDTO[]>(
    scopeKey,
    [],
  );
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(new Set());

  /** The folder and the pass that were read last. */
  const readRef = useRef("");
  useEffect(() => {
    readRef.current = "";
  }, [scopeKey]);

  const isReady = useMemo(
    () => !streamingMetadata && items.some(isLocalPhoto),
    [items, streamingMetadata],
  );
  useEffect(() => {
    // Files that arrive or leave can change the duplicates.
    const read = `${scopeKey}::${revision}::${items.length}`;
    if (!isReady || readRef.current === read) return;
    readRef.current = read;
    void versoBridge
      .invoke("analyzeFolderScans", { ruleID, relativeSubfolderPath, forceIndex: false })
      .then((found) => {
        // Another folder was opened, or a newer pass ended.
        if (readRef.current !== read) return;
        setInsights(found.insights);
        setDuplicateGroups(found.duplicateGroups);
        setDismissedKeys((known) => new Set([...known, ...found.dismissedKeys]));
      })
      .catch(() => {});
  }, [
    isReady,
    items.length,
    relativeSubfolderPath,
    revision,
    ruleID,
    scopeKey,
    setDuplicateGroups,
    setInsights,
  ]);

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
    duplicateGroups,
    dismissedKeys,
    dismiss,
    dismissScanSuggestion,
    forgetRotations,
  };
}
