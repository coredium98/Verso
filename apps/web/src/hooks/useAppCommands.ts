import { useEffect, useLayoutEffect, useRef } from "react";
import { versoBridge } from "../bridge/client";
import type { FolderActionID, WorkbenchTab } from "../types/domain";
import { hasNativeToolbar } from "../utils/platform";

/** What the menus, the native sidebar and the keyboard can do. */
export interface AppCommands {
  selectTab: (tab: WorkbenchTab) => void;
  selectFolder: (ruleID: string, relativePath: string | null, request: number) => void;
  folderAdded: (ruleID: string) => void;
  runFolderAction: (action: FolderActionID, ruleID: string) => void;
  search: () => void;
  newSubfolder: () => void;
  toggleInspector: () => void;
  toggleSettings: () => void;
  checkForUpdates: () => void;
  undo: () => void;
  /** Absent when no folder is open. */
  scanOpenFolder?: () => void;
  /** Shows the renamed photo that is selected. Without a selection, only the menu shows the latest. */
  quickLook: () => void;
  /** Absent when Space belongs to something else, or when nothing is selected. */
  quickLookWithSpace?: () => void;
}

const TABS: Record<string, WorkbenchTab> = { "1": "overview", "2": "studio", "3": "organize" };

/** The shortcut for these keys, or `undefined`. The menus of the Mac app own those with Command. */
function shortcut(event: KeyboardEvent, commands: AppCommands): (() => void) | undefined {
  const tag = (event.target as HTMLElement | null)?.tagName;
  const isInField = tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA";
  const hasModifier = event.metaKey || event.ctrlKey;
  if (event.altKey) return undefined;
  if (event.code === "Space" && !hasModifier && !isInField) return commands.quickLookWithSpace;
  if (!hasModifier || hasNativeToolbar()) return undefined;

  const key = event.key.toLowerCase();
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

/** Listens to the menus and the sidebar of macOS, and to the keyboard. */
export function useAppCommands(commands: AppCommands) {
  const latestRef = useRef(commands);
  // Before the screen shows the new state, so that a shortcut never acts on the previous one.
  useLayoutEffect(() => {
    latestRef.current = commands;
  });

  useEffect(() => {
    const stopMenu = versoBridge.onMenuAction((event) => {
      const current = latestRef.current;
      switch (event.action) {
        case "toggleInspector":
          return current.toggleInspector();
        case "checkForUpdates":
          return current.checkForUpdates();
        case "selectTab":
          return current.selectTab(event.value);
        case "folderAction":
          return current.runFolderAction(event.value, event.ruleID);
        case "selectFolder":
          return current.selectFolder(event.ruleID, event.relativePath ?? null, event.request);
        case "quickLookSelected":
          return current.quickLook();
        case "folderAdded":
          return current.folderAdded(event.ruleID);
        case "focusSubfolderSearch":
          return current.search();
        case "newSubfolder":
          return current.newSubfolder();
        case "undoLatestAction":
          return current.undo();
      }
    });
    const handleKey = (event: KeyboardEvent) => {
      const run = shortcut(event, latestRef.current);
      if (!run) return;
      event.preventDefault();
      run();
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      stopMenu();
      window.removeEventListener("keydown", handleKey);
    };
  }, []);
}
