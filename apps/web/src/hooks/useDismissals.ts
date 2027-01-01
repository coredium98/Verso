import { useCallback, useState } from "react";
import { versoBridge } from "../bridge/client";

/** The suggestions that the person refuses. They leave at once, also the next time the app opens. */
export function useDismissals() {
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(new Set());
  const dismiss = useCallback((keys: string[]) => {
    setDismissedKeys((known) => new Set([...known, ...keys]));
    void versoBridge
      .invoke("dismissAISuggestions", { keys })
      .catch(() => {})
      // The core knows it now: a new set asks what comes instead.
      .then(() => setDismissedKeys((known) => new Set(known)));
  }, []);
  return { dismissedKeys, dismiss };
}
