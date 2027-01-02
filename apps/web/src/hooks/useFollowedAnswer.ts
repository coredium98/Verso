import { useCallback, useEffect, useRef, useState } from "react";
import { versoBridge, type BridgeCommandMap, type BridgeCommandName } from "../bridge/client";
import { useLatest } from "./useLatest";

interface FollowedAnswerOptions {
  /** The last answer stays on screen while this is the same. */
  scope: string;
  /** Another value asks the same question again. */
  change: unknown;
  onError: (error: unknown) => void;
}

/**
 * The answer of the core about something that changes while the person works, such as a folder. It
 * is asked again when the question or `change` is another one, once at a time. `payload` is `null`
 * when there is nothing to ask. `refresh` ends with an answer that was asked for after it began.
 */
export function useFollowedAnswer<K extends BridgeCommandName>(
  command: K,
  payload: BridgeCommandMap[K]["payload"] | null,
  { scope, change, onError }: FollowedAnswerOptions,
) {
  const [last, setLast] = useState<{
    scope: string;
    question: string;
    answer: BridgeCommandMap[K]["result"];
  }>();
  const latestRef = useLatest({ command, payload, scope, onError });
  const stateRef = useRef({ isAsking: false, isClosed: false, waiting: [] as Array<() => void> });

  const refresh = useCallback(async () => {
    const state = stateRef.current;
    const answered = new Promise<void>((resolve) => state.waiting.push(resolve));
    if (!state.isAsking) {
      state.isAsking = true;
      while (state.waiting.length > 0) {
        // What an action just changed is on screen first: one question is then enough.
        await new Promise((resolve) => window.setTimeout(resolve));
        const served = state.waiting.splice(0);
        const { command, payload, scope, onError } = latestRef.current;
        if (payload && !state.isClosed) {
          try {
            const answer = await versoBridge.invoke(command, payload);
            const question = JSON.stringify(payload);
            if (!state.isClosed) setLast({ scope, question, answer });
          } catch (error: unknown) {
            if (!state.isClosed) onError(error);
          }
        }
        served.forEach((resolve) => resolve());
      }
      state.isAsking = false;
    }
    await answered;
  }, [latestRef]);

  const question = JSON.stringify(payload);
  useEffect(() => {
    stateRef.current.isClosed = false;
    void refresh();
  }, [change, question, refresh]);
  useEffect(() => {
    const state = stateRef.current;
    return () => {
      state.isClosed = true;
    };
  }, []);

  // Another folder never shows the answer about the previous one.
  const shown = last?.scope === scope ? last : null;
  return { answer: shown?.answer ?? null, answered: shown?.question ?? null, refresh };
}
