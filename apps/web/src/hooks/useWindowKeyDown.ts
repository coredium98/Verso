import { useEffect, useLayoutEffect, useRef } from "react";

/** Listens to the keyboard while the view is open. `onKeyDown` always sees the latest state. */
export function useWindowKeyDown(onKeyDown: (event: KeyboardEvent) => void) {
  const latest = useRef(onKeyDown);
  // Before the screen shows the new state, so that a key never acts on the previous one.
  useLayoutEffect(() => {
    latest.current = onKeyDown;
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => latest.current(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
}

/** Typing in a field must not trigger the shortcuts of the view. */
export function isTyping(event: KeyboardEvent): boolean {
  const tag = (event.target as HTMLElement | null)?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}
