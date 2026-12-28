import { useState } from "react";

/**
 * Runs `onChange` when `value` is not the one of the last drawing. React then draws again before
 * anything is shown, so the person never sees the previous state. An effect would show it once.
 */
export function useChange(value: unknown, onChange: () => void) {
  const [previous, setPrevious] = useState(value);
  if (!Object.is(previous, value)) {
    setPrevious(value);
    onChange();
  }
}

/** A state that starts again each time `scope` changes, for example with each folder. */
export function useScopedState<T>(scope: unknown, initial: T | (() => T)) {
  const [value, setValue] = useState(initial);
  useChange(scope, () => setValue(initial));
  return [value, setValue] as const;
}
