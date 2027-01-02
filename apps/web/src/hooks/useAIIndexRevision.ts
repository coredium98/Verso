import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";

/**
 * Grows once when a background analysis ends, so views read the new results. Nobody looks at a window
 * that is hidden: it then grows when the window is back.
 */
export function useAIIndexRevision(): number {
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let wasIndexing = false;
    let hasNews = false;
    const show = () => {
      if (!hasNews || document.visibilityState !== "visible") return;
      hasNews = false;
      setRevision((current) => current + 1);
    };
    const stopListening = versoBridge.onAIIndexProgress(({ isIndexing }) => {
      if (wasIndexing && !isIndexing) hasNews = true;
      wasIndexing = isIndexing;
      show();
    });
    document.addEventListener("visibilitychange", show);
    return () => {
      stopListening();
      document.removeEventListener("visibilitychange", show);
    };
  }, []);

  return revision;
}
