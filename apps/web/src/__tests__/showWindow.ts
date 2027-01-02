import { act } from "@testing-library/react";

/** The person puts the window away, or takes it back. Call `showWindow(true)` after the test. */
export function showWindow(isVisible: boolean) {
  const value = isVisible ? "visible" : "hidden";
  Object.defineProperty(document, "visibilityState", { configurable: true, value });
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
}
