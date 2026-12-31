/** What the window looked like last time, and the text that was not saved. */
const PREFIX = "verso.";

export type LayoutKey =
  | "selectedRuleID"
  | "sidebarWidth"
  | "inspectorWidth"
  | "sidebarCollapsed"
  | "inspectorCollapsed"
  | "viewMode"
  | "photoSort"
  | "tileSize"
  | "photoDrafts";

export function readLayout(key: LayoutKey): string | null {
  return typeof window === "undefined" ? null : window.localStorage.getItem(PREFIX + key);
}

/** `null` forgets the value. */
export function saveLayout(key: LayoutKey, value: string | number | boolean | null) {
  if (typeof window === "undefined") return;
  if (value === null) window.localStorage.removeItem(PREFIX + key);
  else window.localStorage.setItem(PREFIX + key, String(value));
}
