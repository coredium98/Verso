import { useCallback, useEffect, useState } from "react";
import { checkForVersoUpdate, type UpdateCheckResult } from "../utils/updateChecker";
import { useChange } from "./useScopedState";

/** Looks for a new version: when the app opens if the person wants it, and on request. */
export function useUpdateCheck(checksAtLaunch: boolean) {
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [isChecking, setIsChecking] = useState(checksAtLaunch);
  const [isBannerDismissed, setIsBannerDismissed] = useState(false);

  const lookForUpdate = useCallback(async () => {
    try {
      const latest = await checkForVersoUpdate();
      setResult(latest);
      if (latest.status === "update_available") setIsBannerDismissed(false);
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
    showsBanner: isAvailable && !isBannerDismissed,
    dismissBanner: () => setIsBannerDismissed(true),
    check,
  };
}
