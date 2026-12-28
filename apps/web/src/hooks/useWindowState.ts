import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";

function isTextField(element: Element | null): boolean {
  return element?.tagName === "INPUT" || element?.tagName === "TEXTAREA";
}

/** What happens to the window itself. */
export function useWindowState() {
  const [isActive, setIsActive] = useState(true);
  const [isDragHovering, setIsDragHovering] = useState(false);
  const [isEditingText, setIsEditingText] = useState(false);

  useEffect(() => {
    const stopActive = versoBridge.onWindowActiveChange(setIsActive);
    const stopDrag = versoBridge.onDragHoverChange(setIsDragHovering);
    const events = new AbortController();
    const { signal } = events;
    const updateEditing = () => setIsEditingText(isTextField(document.activeElement));
    // The menu of the browser only makes sense in text fields.
    const hideBrowserMenu = (event: MouseEvent) => {
      if (!isTextField(event.target as Element | null)) event.preventDefault();
    };
    window.addEventListener("focus", () => setIsActive(true), { signal });
    window.addEventListener("blur", () => setIsActive(false), { signal });
    window.addEventListener("contextmenu", hideBrowserMenu, { signal });
    document.addEventListener("focusin", updateEditing, { signal });
    document.addEventListener("focusout", updateEditing, { signal });
    return () => {
      stopActive();
      stopDrag();
      events.abort();
    };
  }, []);

  return { isActive, isDragHovering, isEditingText };
}
