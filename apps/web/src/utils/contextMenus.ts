import type { ContextMenuEntry } from "../components/ContextMenu";
import type { TranslationCatalog } from "../i18n";
import type { DiscoveredSubfolderDTO, FolderActionID, FolderRuleDTO } from "../types/domain";
import { folderActions } from "./windowState";

export function folderMenu(
  rule: FolderRuleDTO,
  t: TranslationCatalog,
  run: (action: FolderActionID) => void,
): ContextMenuEntry[] {
  return folderActions(rule, t).flatMap((action): ContextMenuEntry[] => {
    const entry = {
      id: action.id,
      label: action.title,
      destructive: action.isDestructive,
      onSelect: () => run(action.id),
    };
    return action.isDestructive ? [{ id: "separator", separator: true }, entry] : [entry];
  });
}

interface SubfolderMenuActions {
  copyPath: () => void;
  reveal: () => void;
  organizeSeries: () => void;
  trimSpaces: () => void;
  numberExisting: () => void;
  togglePause: () => void;
  resetSettings: () => void;
}

export function subfolderMenu(
  subfolder: DiscoveredSubfolderDTO,
  t: TranslationCatalog,
  actions: SubfolderMenuActions,
): ContextMenuEntry[] {
  const { customPrefix, isPaused, counterScopeOverride, detectedSeries } = subfolder;
  const entries: ContextMenuEntry[] = [
    { id: "copyPath", label: t.copyPathAction, onSelect: actions.copyPath },
    { id: "reveal", label: t.revealInFinder, onSelect: actions.reveal },
  ];
  if (detectedSeries && detectedSeries.length > 0) {
    const onSelect = actions.organizeSeries;
    entries.push({ id: "organizeSeries", label: t.seriesOrganizeAction, onSelect });
  }
  entries.push(
    { id: "trimSpaces", label: t.trimSpacesAction, onSelect: actions.trimSpaces },
    { id: "numberExisting", label: t.numberExistingAction, onSelect: actions.numberExisting },
    {
      id: "togglePause",
      label: isPaused ? t.resumeRuleAction : t.pauseRuleAction,
      onSelect: actions.togglePause,
    },
  );
  if (customPrefix.length > 0 || isPaused || counterScopeOverride !== null) {
    entries.push(
      { id: "separator", separator: true },
      { id: "reset", label: t.resetOverride, onSelect: actions.resetSettings },
    );
  }
  return entries;
}

interface RenameMenuActions {
  quickLook: () => void;
  reveal: () => void;
  copyName: () => void;
  undo: () => void;
}

export function renameMenu(t: TranslationCatalog, actions: RenameMenuActions): ContextMenuEntry[] {
  return [
    { id: "quickLook", label: t.quickLookAction, onSelect: actions.quickLook },
    { id: "reveal", label: t.revealInFinder, onSelect: actions.reveal },
    { id: "copyName", label: t.copyFilenameAction, onSelect: actions.copyName },
    { id: "separator", separator: true },
    { id: "undo", label: t.undoRenameAction, onSelect: actions.undo },
  ];
}
