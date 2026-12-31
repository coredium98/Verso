import { useCallback, useEffect, useMemo, useRef } from "react";
import type { MediaMetadataDTO } from "../types/domain";
import { isLocalPhoto } from "../utils/photoFields";
import { useAIIndexRevision } from "./useAIIndexRevision";

export interface FolderFindingsOptions {
  ruleID: string;
  relativeSubfolderPath: string | null;
  items: MediaMetadataDTO[];
  streamingMetadata: boolean;
}

/**
 * Reads what the analysis found in the photos of a folder. It is read once per folder, then when
 * files arrive or leave, when `change` is another number, and each time a pass of the analysis ends.
 * An empty answer is an answer, not a reason to ask again. `read` and `show` must stay the same
 * between two renders. The result reads again, after an answer of the person.
 */
export function useFolderFindings<T>(
  { ruleID, relativeSubfolderPath, items, streamingMetadata }: FolderFindingsOptions,
  read: (folder: { ruleID: string; relativeSubfolderPath: string | null }) => Promise<T>,
  show: (found: T) => void,
  change = 0,
): () => Promise<void> {
  const revision = useAIIndexRevision();
  const scopeKey = `${ruleID}::${relativeSubfolderPath ?? ""}`;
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
    // Files that arrive or leave can change what was found.
    const wanted = `${scopeKey}::${revision}::${items.length}::${change}`;
    if (!isReady || readRef.current === wanted) return;
    readRef.current = wanted;
    void read({ ruleID, relativeSubfolderPath })
      .then((found) => {
        // Another folder was opened, or a newer pass ended.
        if (readRef.current === wanted) show(found);
      })
      .catch(() => {});
  }, [
    change,
    isReady,
    items.length,
    read,
    relativeSubfolderPath,
    revision,
    ruleID,
    scopeKey,
    show,
  ]);

  return useCallback(async () => {
    const current = readRef.current;
    const found = await read({ ruleID, relativeSubfolderPath });
    if (readRef.current === current) show(found);
  }, [read, relativeSubfolderPath, ruleID, show]);
}
