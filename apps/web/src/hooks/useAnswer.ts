import { useEffect } from "react";
import { versoBridge, type BridgeCommandMap, type BridgeCommandName } from "../bridge/client";
import { useScopedState } from "./useScopedState";

interface AnswerOptions {
  /** The last answer stays on the screen while this is the same. By default, it is the question. */
  scope?: string;
  /** Another value asks the same question again. */
  change?: unknown;
  /** Someone who moves or types quickly asks for nothing. */
  pauseMs?: number;
}

/** Long enough to go from photo to photo with the arrows. */
export const PAUSE_BETWEEN_PHOTOS_MS = 100;

/**
 * Asks the core each time the question changes. `payload` is `null` when there is nothing to ask.
 * `answer` is `undefined` until one comes, and `null` when the core could not answer.
 */
export function useAnswer<K extends BridgeCommandName>(
  command: K,
  payload: BridgeCommandMap[K]["payload"] | null,
  { scope, change, pauseMs = 0 }: AnswerOptions = {},
) {
  const question = payload === null ? null : JSON.stringify(payload);
  const [last, setLast] = useScopedState<{
    question: string;
    answer: BridgeCommandMap[K]["result"] | null;
  } | null>(scope ?? question, null);

  useEffect(() => {
    if (question === null) return;
    let isWanted = true;
    const timer = window.setTimeout(() => {
      void versoBridge
        .invoke(command, JSON.parse(question) as BridgeCommandMap[K]["payload"])
        .catch(() => null)
        .then((answer) => {
          if (isWanted) setLast({ question, answer });
        });
    }, pauseMs);
    return () => {
      isWanted = false;
      window.clearTimeout(timer);
    };
  }, [change, command, pauseMs, question, setLast]);

  return { answer: last?.answer, isReading: question !== null && last?.question !== question };
}
