import { useEffect } from "react";
import type { WorkbenchTab } from "../types/domain";
import { useLatest } from "./useLatest";

/** What the keyboard can do. */
export interface AppCommands {
  selectTab: (tab: WorkbenchTab) => void;
  search: () => void;
  newSubfolder: () => void;
  toggleSettings: () => void;
  undo: () => void;
  redo: () => void;
  /** Absent when no folder is open. */
  scanOpenFolder?: () => void;
  /** Shows the renamed photo that is selected. Absent when Space belongs to something else, or when nothing is selected. */
  quickLookWithSpace?: () => void;
}

const TABS: Record<string, WorkbenchTab> = { "1": "overview", "2": "studio", "3": "organize" };

/** The shortcut for these keys, or `undefined`. */
function shortcut(event: KeyboardEvent, commands: AppCommands): (() => void) | undefined {
  const tag = (event.target as HTMLElement | null)?.tagName;
  const isInField = tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA";
  const hasModifier = event.ctrlKey;
  if (event.altKey) return undefined;
  if (event.code === "Space" && !hasModifier && !isInField) return commands.quickLookWithSpace;
  if (!hasModifier) return undefined;

  const key = event.key.toLowerCase();
  // In a field, these keys belong to its text.
  if (key === "y" || (key === "z" && event.shiftKey)) return isInField ? undefined : commands.redo;
  if (event.shiftKey) return key === "n" ? commands.newSubfolder : undefined;
  if (key in TABS) return () => commands.selectTab(TABS[key]);
  switch (key) {
    case "f":
      return commands.search;
    case ",":
      return commands.toggleSettings;
    case "r":
      return commands.scanOpenFolder;
    case "z":
      return isInField ? undefined : commands.undo;
    default:
      return undefined;
  }
}

/** Listens to the keyboard. */
export function useAppCommands(commands: AppCommands) {
  const latestRef = useLatest(commands);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const run = shortcut(event, latestRef.current);
      if (!run) return;
      event.preventDefault();
      run();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [latestRef]);
}
