import { useEffect } from "react";
import { useLatest } from "./useLatest";

/** Listens to the keyboard while the view is open. `onKeyDown` always sees the latest state. */
export function useWindowKeyDown(onKeyDown: (event: KeyboardEvent) => void) {
  const latestRef = useLatest(onKeyDown);
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      // A key pressed in a menu is for the menu.
      if (event.target instanceof Element && event.target.closest('[role="menu"]')) return;
      latestRef.current(event);
    };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [latestRef]);
}

/** Typing in a field must not trigger the shortcuts of the view. */
export function isTyping(event: KeyboardEvent): boolean {
  return isTextField(event.target);
}

export function isTextField(target: EventTarget | null): boolean {
  const tag = (target as HTMLElement | null)?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}
