import { useCallback, useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { AIIndexProgressDTO } from "../types/domain";

/** How far the analysis of the photos is. It is only information, so its failures stay silent. */
export function useAIIndexProgress() {
  const [progress, setProgress] = useState<AIIndexProgressDTO | null>(null);

  useEffect(() => {
    void versoBridge
      .invoke("getAIIndexProgress")
      .then(setProgress)
      .catch(() => {});
    return versoBridge.onAIIndexProgress(setProgress);
  }, []);

  const setPaused = useCallback((paused: boolean) => {
    void versoBridge
      .invoke("setAIIndexPaused", { paused })
      .then(setProgress)
      .catch(() => {});
  }, []);

  return { progress, setPaused };
}
