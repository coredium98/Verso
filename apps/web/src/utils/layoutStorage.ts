/** What the window looked like last time. */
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
  /** A version that the person does not want to hear about again. */
  | "skippedVersion"
  | "exportFormat"
  | "exportSize"
  | "exportDatesFiles"
  /** Before 1.45, the texts that were not saved. The core keeps them now. */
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
