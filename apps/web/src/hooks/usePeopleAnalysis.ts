import { useCallback, useEffect, useMemo, useRef } from "react";
import { versoBridge } from "../bridge/client";
import type { FaceRegionDTO, MediaMetadataDTO, PeopleAnalysisDTO } from "../types/domain";
import { errorMessage } from "../utils/errors";
import {
  buildFaceTileGroups,
  type FaceTileDisplayGroup,
  type FaceTileSource,
} from "../utils/faceClusterDisplay";
import { isLocalPhoto } from "../utils/photoFields";
import { useAIIndexRevision } from "./useAIIndexRevision";
import { useLatest } from "./useLatest";
import { useScopedState } from "./useScopedState";

export interface ReviewFace extends FaceTileSource {
  modifiedAtUnixMs?: number;
  faceRegion: FaceRegionDTO;
  scorePct: number;
  dismissKey?: string;
}

/** Faces that look like the same person. */
export interface FaceGroup {
  id: string;
  /** Who it probably is, or `null` when nobody is known yet. */
  personName: string | null;
  faces: ReviewFace[];
  /** The same faces, with the copies of a photo together. */
  tiles: FaceTileDisplayGroup<ReviewFace>[];
}

function faceGroup(id: string, personName: string | null, faces: ReviewFace[]): FaceGroup {
  return { id, personName, faces, tiles: buildFaceTileGroups(faces) };
}

function groupFaces(analysis: PeopleAnalysisDTO | null): FaceGroup[] {
  const byName = new Map<string, ReviewFace[]>();
  for (const { suggestedName, confidence, ...face } of analysis?.knownSuggestions ?? []) {
    const faces = byName.get(suggestedName) ?? [];
    faces.push({ ...face, scorePct: confidence });
    byName.set(suggestedName, faces);
  }
  return [
    ...Array.from(byName, ([name, faces]) => faceGroup(`known-${name}`, name, faces)),
    ...(analysis?.unknownClusters ?? []).map(({ clusterID, faces }) =>
      faceGroup(
        clusterID,
        null,
        faces.map(({ similarityPct, ...face }) => ({ ...face, scorePct: similarityPct })),
      ),
    ),
  ];
}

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
  const [analysis, setAnalysis] = useScopedState<PeopleAnalysisDTO | null>(scopeKey, null);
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
        if (isLatest()) setAnalysis(found);
      } catch (error: unknown) {
        if (isLatest()) onErrorRef.current(errorMessage(error));
      } finally {
        if (isLatest()) {
          isSearchingRef.current = false;
          setIsAnalyzing(false);
        }
      }
    },
    [onErrorRef, relativeSubfolderPath, ruleID, setAnalysis, setIsAnalyzing],
  );

  const hasLocalPhotos = useMemo(() => items.some(isLocalPhoto), [items]);
  useEffect(() => {
    const read = `${scopeKey}::${revision}`;
    // One automatic attempt per folder: a failure must not start again in a loop.
    if (!hasLocalPhotos || streamingMetadata || readRef.current === read) return;
    readRef.current = read;
    void analyze();
  }, [analyze, hasLocalPhotos, revision, scopeKey, streamingMetadata]);

  const groups = useMemo(() => groupFaces(analysis), [analysis]);
  return { scope: scopeKey, groups, isAnalyzing, hasLocalPhotos, analyze };
}

export type PeopleAnalysis = ReturnType<typeof usePeopleAnalysis>;
