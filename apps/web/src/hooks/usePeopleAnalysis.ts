import { useCallback, useEffect, useMemo, useRef } from "react";
import { versoBridge } from "../bridge/client";
import type { FaceGroupDTO, MediaMetadataDTO } from "../types/domain";
import { errorMessage } from "../utils/errors";
import { isLocalPhoto } from "../utils/photoFields";
import { useAIIndexRevision } from "./useAIIndexRevision";
import { useLatest } from "./useLatest";
import { useScopedState } from "./useScopedState";

const NO_GROUP: FaceGroupDTO[] = [];

interface PeopleAnalysisOptions {
  ruleID: string;
  relativeSubfolderPath: string | null;
  items: MediaMetadataDTO[];
  streamingMetadata: boolean;
  onError: (message: string) => void;
}

/** The faces of a folder that wait for a name. */
export function usePeopleAnalysis({
  ruleID,
  relativeSubfolderPath,
  items,
  streamingMetadata,
  onError,
}: PeopleAnalysisOptions) {
  const revision = useAIIndexRevision();
  const scopeKey = `${ruleID}::${relativeSubfolderPath ?? ""}`;
  const [groups, setGroups] = useScopedState(scopeKey, NO_GROUP);
  const [isAnalyzing, setIsAnalyzing] = useScopedState(scopeKey, false);
  /** Only the latest request may answer. */
  const requestRef = useRef(0);
  const isSearchingRef = useRef(false);
  const readRef = useRef("");
  const onErrorRef = useLatest(onError);

  useEffect(() => {
    requestRef.current += 1;
    isSearchingRef.current = false;
    readRef.current = "";
  }, [scopeKey]);

  const analyze = useCallback(
    async (forceIndex = false) => {
      // A search for new faces will answer with everything.
      if (!forceIndex && isSearchingRef.current) return;
      isSearchingRef.current = forceIndex;
      const request = ++requestRef.current;
      const isLatest = () => request === requestRef.current;
      // The automatic reading is short, and a click must work while it runs.
      setIsAnalyzing(forceIndex);
      try {
        const found = await versoBridge.invoke("analyzeFolderPeople", {
          ruleID,
          relativeSubfolderPath,
          forceIndex,
        });
        if (isLatest()) setGroups(found.groups);
      } catch (error: unknown) {
        if (isLatest()) onErrorRef.current(errorMessage(error));
      } finally {
        if (isLatest()) {
          isSearchingRef.current = false;
          setIsAnalyzing(false);
        }
      }
    },
    [onErrorRef, relativeSubfolderPath, ruleID, setGroups, setIsAnalyzing],
  );

  const hasLocalPhotos = useMemo(() => items.some(isLocalPhoto), [items]);
  useEffect(() => {
    const read = `${scopeKey}::${revision}`;
    // One automatic attempt per folder: a failure must not start again in a loop.
    if (!hasLocalPhotos || streamingMetadata || readRef.current === read) return;
    readRef.current = read;
    void analyze();
  }, [analyze, hasLocalPhotos, revision, scopeKey, streamingMetadata]);

  return { scope: scopeKey, groups, isAnalyzing, hasLocalPhotos, analyze };
}
