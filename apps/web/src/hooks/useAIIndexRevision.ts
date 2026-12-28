import { useEffect, useRef, useState } from "react";
import { versoBridge } from "../bridge/client";

/** Grows each time a background indexing pass ends, so views read the new results once. */
export function useAIIndexRevision(): number {
  const [revision, setRevision] = useState(0);
  const wasIndexingRef = useRef(false);

  useEffect(
    () =>
      versoBridge.onAIIndexProgress((progress) => {
        if (wasIndexingRef.current && !progress.isIndexing) {
          setRevision((current) => current + 1);
        }
        wasIndexingRef.current = progress.isIndexing;
      }),
    [],
  );

  return revision;
}
