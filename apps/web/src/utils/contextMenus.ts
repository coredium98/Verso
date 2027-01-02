import type { ContextMenuEntry } from "../components/ContextMenu";
import type { TranslationCatalog } from "../i18n";
import type {
  AlbumActionID,
  DiscoveredSubfolderDTO,
  FolderActionID,
  FolderRuleDTO,
  PhotoAppDTO,
} from "../types/domain";
import { albumActions } from "./albums";
import { folderActions } from "./folderActions";

function actionMenu<ID extends string>(
  actions: Array<{ id: ID; title: string; isDestructive?: boolean }>,
  run: (action: ID) => void,
): ContextMenuEntry[] {
  return actions.flatMap((action): ContextMenuEntry[] => {
    const entry = {
      id: action.id,
      label: action.title,
      destructive: action.isDestructive,
      onSelect: () => run(action.id),
    };
    return action.isDestructive ? [{ id: "separator", separator: true }, entry] : [entry];
  });
}

export function folderMenu(
  rule: FolderRuleDTO,
  t: TranslationCatalog,
  run: (action: FolderActionID) => void,
): ContextMenuEntry[] {
  return actionMenu(folderActions(rule, t), run);
}

export function albumMenu(
  t: TranslationCatalog,
  run: (action: AlbumActionID) => void,
): ContextMenuEntry[] {
  return actionMenu(albumActions(t), run);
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

/** The apps that open photos, the default one first, then a free choice, for one file at a time. */
export function openWithMenu(
  apps: PhotoAppDTO[],
  t: TranslationCatalog,
  canChooseAnother: boolean,
  open: (appID?: string) => void,
): ContextMenuEntry[] {
  const entries: ContextMenuEntry[] = apps.map(({ id, name, icon }) => ({
    id,
    icon,
    label: name,
    onSelect: () => open(id),
  }));
  if (canChooseAnother) {
    if (entries.length > 0) entries.push({ id: "separator", separator: true });
    entries.push({ id: "other", label: t.openWithOther, onSelect: () => open() });
  }
  return entries.length > 0 ? entries : [{ id: "none", label: t.openWithNoApp }];
}

interface PhotoMenuActions {
  /** Absent when the photo is already in large. */
  open?: () => void;
  /** Shows the photo or plays the video with the system. */
  quickLook: () => void;
  reveal: () => void;
  /** The apps that open these photos. */
  openWith: () => Promise<ContextMenuEntry[]>;
  /** Absent without an app that edits photos. */
  editElsewhere?: { label: string; run: () => void };
  addToAlbum: () => void;
  /** Absent without a photo that can be shown. */
  askFamily?: () => void;
  /** Absent outside an album. */
  removeFromAlbum?: () => void;
  /** Absent without a photo that can have stars. */
  favorite?: { isOn: boolean; toggle: () => void };
  rename: () => void;
  /** Absent when the folder has no other place for photos. */
  move?: () => void;
  /** Absent without a photo that can turn. */
  rotate?: (degreesClockwise: number) => void;
  /** Absent without a photo that can be cropped. */
  crop?: () => void;
  tagFaces?: () => void;
  /** Absent outside the photos of a person. */
  changePerson?: () => void;
  restoreColors?: () => void;
  splitScan?: () => void;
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
  const openWith = { id: "openWith", label: t.openWithAction, loadSubmenu: actions.openWith };
  const entries: ContextMenuEntry[] = [];
  if (count === 1) {
    if (actions.open) {
      entries.push({ id: "open", label: t.loupeOpenButton, onSelect: actions.open });
    }
    entries.push(
      openWith,
      { id: "quickLook", label: t.quickLookAction, onSelect: actions.quickLook },
      { id: "reveal", label: t.revealInFinder, onSelect: actions.reveal },
    );
  } else {
    entries.push(openWith);
  }
  if (actions.editElsewhere) {
    const { label, run } = actions.editElsewhere;
    entries.splice(entries.indexOf(openWith) + 1, 0, { id: "editElsewhere", label, onSelect: run });
  }
  entries.push({ id: "fileSeparator", separator: true });
  if (actions.favorite) {
    const { isOn, toggle } = actions.favorite;
    const label = isOn ? t.removeFavoriteAction : t.addFavoriteAction;
    entries.push({ id: "favorite", label, onSelect: toggle });
  }
  entries.push({ id: "addToAlbum", label: t.albumAddAction, onSelect: actions.addToAlbum });
  if (actions.askFamily) {
    entries.push({ id: "askFamily", label: t.familyAction, onSelect: actions.askFamily });
  }
  if (actions.removeFromAlbum) {
    const onSelect = actions.removeFromAlbum;
    entries.push({ id: "removeFromAlbum", label: t.albumRemovePhotosAction, onSelect });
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
  if (count === 1 && actions.crop) {
    entries.push({ id: "crop", label: t.cropAction, onSelect: actions.crop });
  }
  if (count === 1) {
    const forOne = [
      { id: "restoreColors", label: t.scanRestoreColorButton, onSelect: actions.restoreColors },
      { id: "splitScan", label: t.scanSplitFlatbedButton, onSelect: actions.splitScan },
      { id: "tagFaces", label: t.studioTagFacesButton, onSelect: actions.tagFaces },
    ];
    entries.push(...forOne.filter(({ onSelect }) => onSelect));
  }
  if (actions.changePerson) {
    const onSelect = actions.changePerson;
    entries.push({ id: "changePerson", label: t.wrongPersonAction, onSelect });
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
