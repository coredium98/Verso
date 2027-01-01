import { useEffect, useState } from "react";
import { versoBridge, type BridgeCommandMap, type BridgeCommandName } from "../bridge/client";
import { useAction } from "./useAction";

const READ_EVERY_MS = 400;
/** A disk can come or leave, and another part of the window can start the same work. */
const LOOK_EVERY_MS = 5000;

/** What the core does for a long time. While it runs, this reads how far it is. */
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
    const read = () =>
      versoBridge
        .invoke(command, {} as BridgeCommandMap[K]["payload"])
        .then((next) => {
          if (!isClosed) setStatus(next);
        })
        // The next reading can work.
        .catch(() => undefined);
    void read();
    const timer = window.setInterval(() => void read(), isLive ? READ_EVERY_MS : LOOK_EVERY_MS);
    return () => {
      isClosed = true;
      window.clearInterval(timer);
    };
  }, [command, isLive]);

  const change = (answer: () => Promise<Status>) =>
    run("change", async () => setStatus(await answer()));

  return { status, error, isBusy: running !== null, change };
}
