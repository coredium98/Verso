import { useCallback, useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { ActionStepsDTO } from "../types/domain";

/** The suggestions that the person refuses. They leave at once, also the next time the app opens. */
export function useDismissals() {
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(new Set());
  useEffect(() => {
    let known: ActionStepsDTO | null = null;
    return versoBridge.subscribe(({ steps }) => {
      const isNew = steps.undoAt !== known?.undoAt || steps.redo !== known?.redo;
      known = steps;
      // The person took an answer back. The core knows the ones that stay.
      if (isNew && steps.redo === "answer") setDismissedKeys(new Set());
    });
  }, []);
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
