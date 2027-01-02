import { useCallback, useEffect, useRef, useState } from "react";
import { checkForVersoUpdate, type UpdateCheckResult } from "../utils/updateChecker";
import { readLayout, saveLayout } from "../utils/layoutStorage";
import { useChange } from "./useScopedState";

/** The app stays open for days: it looks again this often. */
const PAUSE_MS = 60 * 60 * 1000;
/** The person goes from one app to another many times an hour, and GitHub counts the questions. */
const SHORTEST_PAUSE_MS = 10 * 60 * 1000;

/** Looks for a new version: on request, and by itself while the app is open if the person wants it. */
export function useUpdateCheck(checksByItself: boolean) {
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [isChecking, setIsChecking] = useState(checksByItself);
  const [skipped, setSkipped] = useState(() => readLayout("skippedVersion"));

  const lastLook = useRef(0);

  const lookForUpdate = useCallback(async () => {
    lastLook.current = Date.now();
    try {
      const latest = await checkForVersoUpdate();
      // A later check that fails does not hide the version that was found.
      setResult((known) =>
        latest.status === "error" && known?.status === "update_available" ? known : latest,
      );
      return latest;
    } finally {
      setIsChecking(false);
    }
  }, []);

  const check = () => {
    setIsChecking(true);
    return lookForUpdate();
  };

  // The settings arrive a little after the app opens.
  useChange(checksByItself, () => {
    if (checksByItself) setIsChecking(true);
  });
  useEffect(() => {
    if (!checksByItself) return;
    void lookForUpdate();
    const comeBack = () => {
      if (Date.now() - lastLook.current >= SHORTEST_PAUSE_MS) void lookForUpdate();
    };
    const timer = window.setInterval(comeBack, PAUSE_MS);
    window.addEventListener("focus", comeBack);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", comeBack);
    };
  }, [checksByItself, lookForUpdate]);

  const isAvailable = result?.status === "update_available";
  return {
    result,
    isChecking,
    isAvailable,
    /** The settings still offer a version that was skipped. */
    showsBanner: isAvailable && result.latestVersion !== skipped,
    skipVersion: () => {
      const version = result?.latestVersion ?? null;
      saveLayout("skippedVersion", version);
      setSkipped(version);
    },
    check,
  };
}
