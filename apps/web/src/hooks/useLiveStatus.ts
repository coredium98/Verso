import { useEffect, useState } from "react";
import { versoBridge, type BridgeCommandMap, type BridgeCommandName } from "../bridge/client";
import { useAction } from "./useAction";

const READ_EVERY_MS = 400;
/** A disk can come or leave, and another part of the window can start the same work. */
const LOOK_EVERY_MS = 5000;

/**
 * What the core does for a long time. While it runs, this reads how far it is. Nothing is asked while
 * nobody can see the window.
 */
export function useLiveStatus<K extends BridgeCommandName>(
  command: K,
  isRunning: (status: BridgeCommandMap[K]["result"]) => boolean,
) {
  type Status = BridgeCommandMap[K]["result"];
  const [status, setStatus] = useState<Status | null>(null);
  const { running, error, run } = useAction<"change">();
  const isLive = status !== null && isRunning(status);

  useEffect(() => {
    let isClosed = false;
    let timer: number | undefined;
    const read = () =>
      void versoBridge
        .invoke(command, {} as BridgeCommandMap[K]["payload"])
        .then((next) => {
          if (!isClosed) setStatus(next);
        })
        // The next reading can work.
        .catch(() => undefined);
    const follow = () => {
      window.clearInterval(timer);
      if (document.visibilityState !== "visible") return;
      read();
      timer = window.setInterval(read, isLive ? READ_EVERY_MS : LOOK_EVERY_MS);
    };
    follow();
    document.addEventListener("visibilitychange", follow);
    return () => {
      isClosed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", follow);
    };
  }, [command, isLive]);

  const change = (answer: () => Promise<Status>) =>
    run("change", async () => setStatus(await answer()));

  return { status, error, isBusy: running !== null, change };
}
