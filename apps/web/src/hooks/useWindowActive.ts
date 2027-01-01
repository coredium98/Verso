import { useEffect, useState } from "react";

function isTextField(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
}

// The menu of the browser only makes sense in text fields.
function hideBrowserMenu(event: MouseEvent) {
  if (!isTextField(event.target)) event.preventDefault();
}

/** Whether the window is the one in front. */
export function useWindowActive(): boolean {
  const [isActive, setIsActive] = useState(true);
  useEffect(() => {
    const events = new AbortController();
    const { signal } = events;
    window.addEventListener("focus", () => setIsActive(true), { signal });
    window.addEventListener("blur", () => setIsActive(false), { signal });
    window.addEventListener("contextmenu", hideBrowserMenu, { signal });
    return () => events.abort();
  }, []);
  return isActive;
}
