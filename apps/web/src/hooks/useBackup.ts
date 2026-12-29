import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { BackupOptionsDTO, BackupStatusDTO } from "../types/domain";
import { useAction } from "./useAction";

const READ_EVERY_MS = 400;
/** A disk can come or leave, and Verso can start by itself. */
const LOOK_EVERY_MS = 5000;

/** The second copy of the watched folders. While it runs, this reads how far it is. */
export function useBackup() {
  const [status, setStatus] = useState<BackupStatusDTO | null>(null);
  const { running, error, run } = useAction<"backup">();
  const isRunning = Boolean(status?.progress);

  useEffect(() => {
    let isClosed = false;
    const read = () =>
      versoBridge
        .invoke("getBackupStatus")
        .then((next) => {
          if (!isClosed) setStatus(next);
        })
        // The next reading can work.
        .catch(() => undefined);
    void read();
    const timer = window.setInterval(() => void read(), isRunning ? READ_EVERY_MS : LOOK_EVERY_MS);
    return () => {
      isClosed = true;
      window.clearInterval(timer);
    };
  }, [isRunning]);

  const change = (answer: () => Promise<BackupStatusDTO>) =>
    run("backup", async () => setStatus(await answer()));

  return {
    status,
    error,
    isBusy: running !== null,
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
