import { useCallback, useEffect, useState } from "react";
import { checkForVersoUpdate, type UpdateCheckResult } from "../utils/updateChecker";

/** Looks for a new version: when the app opens if the person wants it, and on request. */
export function useUpdateCheck(checksAtLaunch: boolean) {
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isBannerDismissed, setIsBannerDismissed] = useState(false);

  const check = useCallback(async () => {
    setIsChecking(true);
    try {
      const latest = await checkForVersoUpdate();
      setResult(latest);
      if (latest.status === "update_available") setIsBannerDismissed(false);
      return latest;
    } finally {
      setIsChecking(false);
    }
  }, []);

  useEffect(() => {
    if (checksAtLaunch) void check();
  }, [check, checksAtLaunch]);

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
