import type { AccentColor, PreferencesDTO } from "../types/domain";

/** Where the preferences were kept until version 1.11.8, before the shared core stored them. */
const OLD_KEYS = {
  appearance: "verso.appearance",
  textScale: "verso.textScale",
  highContrast: "verso.highContrast",
  checksForUpdates: "verso.autoCheckUpdates",
} as const;

/** The preferences left by an earlier version, or `null` when there are none. */
export function readOldPreferences(): Partial<PreferencesDTO> | null {
  const read = (key: string) => window.localStorage.getItem(key);
  const old: Partial<PreferencesDTO> = {};
  const appearance = read(OLD_KEYS.appearance);
  if (appearance === "light" || appearance === "dark") old.appearance = appearance;
  if (read(OLD_KEYS.textScale) === "large") old.textScale = "large";
  if (read(OLD_KEYS.highContrast) === "true") old.highContrast = true;
  if (read(OLD_KEYS.checksForUpdates) === "false") old.checksForUpdates = false;
  return Object.keys(old).length > 0 ? old : null;
}

export function forgetOldPreferences(): void {
  for (const key of Object.values(OLD_KEYS)) window.localStorage.removeItem(key);
}

const isAskedOfSystem = (query: string) =>
  typeof window.matchMedia === "function" && window.matchMedia(query).matches;

/** Calls `onChange` when the person changes the contrast in the settings of the system. */
export function followSystemContrast(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const contrast = window.matchMedia("(prefers-contrast: more)");
  contrast.addEventListener("change", onChange);
  return () => contrast.removeEventListener("change", onChange);
}

/** The colour that the page shows. Without a choice, it is the rose of Verso. */
export function shownAccent(color: AccentColor): Exclude<AccentColor, "system"> {
  return color === "system" ? "pink" : color;
}

/**
 * Lets the styles follow what the person chose here and in the settings of the system. The app around
 * the page applies the light or dark appearance itself.
 */
export function applyPreferences({ accentColor, textScale, highContrast }: PreferencesDTO): void {
  const root = document.documentElement;
  root.dataset.accent = shownAccent(accentColor);
  const isLarge = textScale === "large";
  root.toggleAttribute("data-text-scale", isLarge);
  if (isLarge) root.dataset.textScale = "large";
  const isHigh = highContrast || isAskedOfSystem("(prefers-contrast: more)");
  root.toggleAttribute("data-contrast", isHigh);
  if (isHigh) root.dataset.contrast = "high";
  const isOpaque = isAskedOfSystem("(prefers-reduced-transparency: reduce)");
  root.toggleAttribute("data-reduce-transparency", isOpaque);
}
