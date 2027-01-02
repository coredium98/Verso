import { useCallback, useEffect, useState } from "react";
import { checkForVersoUpdate, type UpdateCheckResult } from "../utils/updateChecker";
import { readLayout, saveLayout } from "../utils/layoutStorage";
import { useChange } from "./useScopedState";

/** Looks for a new version: when the app opens if the person wants it, and on request. */
export function useUpdateCheck(checksAtLaunch: boolean) {
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [isChecking, setIsChecking] = useState(checksAtLaunch);
  const [skipped, setSkipped] = useState(() => readLayout("skippedVersion"));

  const lookForUpdate = useCallback(async () => {
    try {
      const latest = await checkForVersoUpdate();
      setResult(latest);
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
  useChange(checksAtLaunch, () => {
    if (checksAtLaunch) setIsChecking(true);
  });
  useEffect(() => {
    if (checksAtLaunch) void lookForUpdate();
  }, [checksAtLaunch, lookForUpdate]);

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
