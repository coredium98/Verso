import { useLayoutEffect, useRef } from "react";

/** What the screen shows now, for code that runs later: a timer, an answer or a key. */
export function useLatest<T>(value: T) {
  const latestRef = useRef(value);
  useLayoutEffect(() => {
    latestRef.current = value;
  });
  return latestRef;
}
