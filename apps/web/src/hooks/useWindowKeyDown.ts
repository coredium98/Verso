import { useEffect } from "react";
import { useLatest } from "./useLatest";

/** Listens to the keyboard while the view is open. `onKeyDown` always sees the latest state. */
export function useWindowKeyDown(onKeyDown: (event: KeyboardEvent) => void) {
  const latestRef = useLatest(onKeyDown);
  useEffect(() => {
    const listen = (event: KeyboardEvent) => latestRef.current(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [latestRef]);
}

/** Typing in a field must not trigger the shortcuts of the view. */
export function isTyping(event: KeyboardEvent): boolean {
  const tag = (event.target as HTMLElement | null)?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}
