import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { BackupStatusDTO } from "../types/domain";
import { useAction } from "./useAction";

const READ_EVERY_MS = 400;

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
    const timer = isRunning ? window.setInterval(() => void read(), READ_EVERY_MS) : undefined;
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
    stop: () => change(() => versoBridge.invoke("stopBackup")),
  };
}
