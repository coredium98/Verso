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

interface PhotoMenuActions {
  open: () => void;
  /** Shows the photo or plays the video with the system. */
  quickLook: () => void;
  reveal: () => void;
  openWith: () => void;
  /** Absent without a photo that can have stars. */
  favorite?: { isOn: boolean; toggle: () => void };
  rename: () => void;
  /** Absent when the folder has no other place for photos. */
  move?: () => void;
  /** Absent without a photo that can turn. */
  rotate?: (degreesClockwise: number) => void;
  exportCopies?: () => void;
  trash: () => void;
}

/** What to do with the chosen photos. Some choices only make sense for one of them. */
export function photoMenu(
  count: number,
  t: TranslationCatalog,
  actions: PhotoMenuActions,
): ContextMenuEntry[] {
  const { rotate } = actions;
  const entries: ContextMenuEntry[] = [];
  if (count === 1) {
    entries.push(
      { id: "open", label: t.loupeOpenButton, onSelect: actions.open },
      { id: "quickLook", label: t.quickLookAction, onSelect: actions.quickLook },
      { id: "reveal", label: t.revealInFinder, onSelect: actions.reveal },
    );
  }
  entries.push({ id: "openWith", label: t.openWithAction, onSelect: actions.openWith });
  entries.push({ id: "fileSeparator", separator: true });
  if (actions.favorite) {
    const { isOn, toggle } = actions.favorite;
    const label = isOn ? t.removeFavoriteAction : t.addFavoriteAction;
    entries.push({ id: "favorite", label, onSelect: toggle });
  }
  if (count === 1) {
    entries.push({ id: "rename", label: t.renamePhotoAction, onSelect: actions.rename });
  }
  if (actions.move) entries.push({ id: "move", label: t.movePhotosAction, onSelect: actions.move });
  if (rotate) {
    entries.push(
      { id: "rotateLeft", label: t.rotateLeftTooltip, onSelect: () => rotate(270) },
      { id: "rotateRight", label: t.rotateRightTooltip, onSelect: () => rotate(90) },
    );
  }
  if (actions.exportCopies) {
    entries.push({ id: "export", label: t.exportPhotosAction, onSelect: actions.exportCopies });
  }
  if (!entries.at(-1)?.separator) entries.push({ id: "trashSeparator", separator: true });
  entries.push({
    id: "trash",
    label: t.trashPhotosAction,
    destructive: true,
    onSelect: actions.trash,
  });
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
