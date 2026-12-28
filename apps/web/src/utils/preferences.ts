import type { PreferencesDTO } from "../types/domain";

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

/** Lets the styles follow what the person chose. */
export function applyPreferences(preferences: PreferencesDTO): void {
  const { appearance, textScale, highContrast } = preferences;
  const root = document.documentElement;
  root.toggleAttribute("data-theme", appearance !== "system");
  if (appearance !== "system") root.dataset.theme = appearance;
  root.toggleAttribute("data-text-scale", textScale === "large");
  if (textScale === "large") root.dataset.textScale = "large";
  root.toggleAttribute("data-contrast", highContrast);
  if (highContrast) root.dataset.contrast = "high";
}
