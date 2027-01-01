import { versoBridge } from "../bridge/client";
import type { BackupOptionsDTO } from "../types/domain";
import { useLiveStatus } from "./useLiveStatus";

/** The second copy of the watched folders. */
export function useBackup() {
  const { status, error, isBusy, change } = useLiveStatus("getBackupStatus", ({ progress }) =>
    Boolean(progress),
  );

  return {
    status,
    error,
    isBusy,
    chooseFolder: () => change(() => versoBridge.invoke("chooseBackupFolder", {})),
    start: (checkEverything: boolean) =>
      change(() => versoBridge.invoke("startBackup", { checkEverything })),
    setOptions: (options: BackupOptionsDTO) =>
      change(() => versoBridge.invoke("setBackupOptions", options)),
    restore: (moments: string[]) => change(() => versoBridge.invoke("restorePhotos", { moments })),
    restoreSettings: () => change(() => versoBridge.invoke("restoreSettings")),
    restoreEverything: () => change(() => versoBridge.invoke("restoreEverything", {})),
    stop: () => change(() => versoBridge.invoke("stopBackup")),
  };
}
