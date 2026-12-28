import { useState } from "react";
import { errorMessage } from "../utils/errors";

/** Runs what a button starts, one action at a time, and keeps the message when it fails. */
export function useAction<Name extends string>(onError?: (message: string) => void) {
  const [running, setRunning] = useState<Name | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (name: Name, action: () => Promise<void>) => {
    setRunning(name);
    setError(null);
    try {
      await action();
    } catch (failure: unknown) {
      const message = errorMessage(failure);
      setError(message);
      onError?.(message);
    } finally {
      setRunning(null);
    }
  };

  return { running, error, run };
}
