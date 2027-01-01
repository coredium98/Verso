import { useCallback, useEffect, useMemo, useState } from "react";
import { versoBridge } from "../bridge/client";
import { useFolderMedia } from "../hooks/useFolderMediaStore";
import { useNativePhotos, useNativeSelection } from "../hooks/useNativePhotos";
import { usePhotoDraft } from "../hooks/usePhotoDraft";
import { usePhotoEditOutcome } from "../hooks/usePhotoEditOutcome";
import { usePhotoFiles, type RunCommand } from "../hooks/usePhotoFiles";
import { usePhotoSelection } from "../hooks/usePhotoSelection";
import { useAlbums } from "../hooks/useAlbums";
import { useDateEstimate } from "../hooks/useDateEstimate";
import { useEventPlace } from "../hooks/useEventPlace";
import { usePhotoSuggestions } from "../hooks/usePhotoSuggestions";
import { usePhotoView } from "../hooks/usePhotoView";
import { useScanInsights } from "../hooks/useScanInsights";
import { useLatest } from "../hooks/useLatest";
import { useSimilarScenes } from "../hooks/useSimilarScenes";
import { isTyping, useWindowKeyDown } from "../hooks/useWindowKeyDown";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type {
  AlbumDTO,
  Lives,
  FaceRegionDTO,
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  PhotoActionID,
  PhotoExportFormat,
  PhotoFilterID,
  PhotoSourceDTO,
  TypedDraftDTO,
  UILanguage,
} from "../types/domain";
import { openWithMenu, photoMenu } from "../utils/contextMenus";
import { errorMessage } from "../utils/errors";
import type { SearchToken } from "../utils/photoSearch";
import { draftPlaceLabel } from "../utils/photoDraft";
import {
  formatSamples,
  hasPhotoDate,
  hasPhotoPlace,
  isLocalPhoto,
  photoPeople,
  uniqueNames,
} from "../utils/photoFields";
import { PHOTO_SORTS } from "../utils/photoSort";
import { hasAppleServices, hasNativeToolbar } from "../utils/platform";
import { isFavorite, ratingForKey, toggledFavorite } from "../utils/rating";
import { ContextMenu, type ContextMenuEntry } from "./ContextMenu";
import { ExportPhotosDialog } from "./ExportPhotosDialog";
import { FamilyDialog } from "./family/FamilyDialog";
import { FaceTagModal } from "./FaceTagModal";
import { FinderViewSwitcher, type FinderViewMode } from "./FinderViewSwitcher";
import { MediaViewRenderer } from "./MediaViewRenderer";
import { PeopleClusterBanner } from "./PeopleClusterBanner";
import { PhotoLoupeModal } from "./PhotoLoupeModal";
import { CropPhotoDialog } from "./CropPhotoDialog";
import { PhotoRestorationModal } from "./PhotoRestorationModal";
import { SfIcon } from "./SfIcons";
import { SmartSearchBar, type SearchScope } from "./SmartSearchBar";
import { NameDialog } from "./NameDialog";
import { AlbumPickerDialog } from "./studio/AlbumPickerDialog";
import { FolderPathBar } from "./studio/FolderPathBar";
import { MovePhotosDialog } from "./studio/MovePhotosDialog";
import { RenamePhotoDialog } from "./studio/RenamePhotoDialog";
import { SimilarScenesBanner } from "./studio/SimilarScenesBanner";
import { StudioInspector } from "./studio/StudioInspector";
import { StudioTile } from "./studio/StudioTile";
import { ViewOptions } from "./studio/ViewOptions";
import { VirtualizedPhotoGrid } from "./VirtualizedPhotoGrid";
import { useScopedState } from "../hooks/useScopedState";
import { useShownPhotos } from "../hooks/useShownPhotos";
import { carryDraft, reloadDrafts, useTypedDrafts } from "../utils/draftStorage";

function isDeleteKey(event: KeyboardEvent): boolean {
  const hasModifier = event.metaKey || event.ctrlKey || event.altKey || event.shiftKey;
  return !hasModifier && (event.key === "Delete" || event.key === "Backspace");
}

/** Command-Delete on a Mac, where the menu owns it, and Delete on Windows. */
function isTrashShortcut(event: KeyboardEvent): boolean {
  if (event.key === "Delete") return !event.shiftKey;
  return event.key === "Backspace" && event.metaKey && !hasNativeToolbar();
}

interface VersoStudioProps {
  /** The watched folder, or the album. */
  rule: PhotoSourceDTO;
  albums: AlbumDTO[];
  lives: Lives;
  album?: AlbumDTO | null;
  selectedSubfolderPath: string | null;
  onSelectSubfolderPath: (path: string | null) => void;
  viewMode: FinderViewMode;
  onChangeViewMode: (mode: FinderViewMode) => void;
  language: UILanguage;
  t: TranslationCatalog;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  /** Shows a part of the folder only, such as the photos of a person. */
  subsetFilter?: ((item: MediaMetadataDTO) => boolean) | null;
  hidePeopleBanner?: boolean;
  compactDrilldownMode?: boolean;
  /** Follows the button that shows the panel on the right. */
  isEditorVisible?: boolean;
  onQuickLook: (filePath: string) => void;
  runCommand: RunCommand;
  onStatusNotice: (message: string, canUndo?: boolean) => void;
  onError: (message: string) => void;
}

const NO_PHOTOS: MediaMetadataDTO[] = [];

/**
 * The contact sheet of a folder, with the form that dates, places and tells its photos. The Mac app
 * shows the photos and their details itself: only the large view and the dialogs are left here.
 */
export function VersoStudio({
  rule,
  albums,
  lives,
  album = null,
  selectedSubfolderPath,
  onSelectSubfolderPath,
  viewMode,
  onChangeViewMode,
  language,
  t,
  searchInputRef,
  subsetFilter = null,
  hidePeopleBanner = false,
  compactDrilldownMode = false,
  isEditorVisible = true,
  onQuickLook,
  runCommand,
  onStatusNotice,
  onError,
}: VersoStudioProps) {
  const isBesideNativePhotos = hasNativeToolbar() && !compactDrilldownMode;
  const openSearch = album?.search;
  const [filter, setFilter] = useState<PhotoFilterID>(openSearch?.filter ?? "all");
  const [searchQuery, setSearchQuery] = useState(openSearch?.text ?? "");
  const [searchTokens, setSearchTokens] = useState<SearchToken[]>(openSearch?.tokens ?? []);
  const [faceTagPhoto, setFaceTagPhoto] = useState<MediaMetadataDTO | null>(null);
  const [restorePhoto, setRestorePhoto] = useState<MediaMetadataDTO | null>(null);
  const [croppedPhoto, setCroppedPhoto] = useState<MediaMetadataDTO | null>(null);
  const [renamedPhoto, setRenamedPhoto] = useState<MediaMetadataDTO | null>(null);
  const [movedPaths, setMovedPaths] = useState<string[] | null>(null);
  const [albumPaths, setAlbumPaths] = useState<string[] | null>(null);
  const [applePhotosPaths, setApplePhotosPaths] = useState<string[] | null>(null);
  const [isSavingSearch, setIsSavingSearch] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextMenuEntry[] } | null>(
    null,
  );
  const [isSplitting, setIsSplitting] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isAskingFamily, setIsAskingFamily] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  // The loupe keeps the list it was opened with: saving a date under the "No date" filter
  // must not move the other photos.
  const [loupe, setLoupe] = useState<{ paths: string[]; filePath: string } | null>(null);

  const scopeKey = `${rule.id}::${selectedSubfolderPath ?? ""}`;
  const [searchScope, setSearchScope] = useScopedState<SearchScope>(scopeKey, "current");
  const subfolderPath = searchScope === "parent" ? null : selectedSubfolderPath;

  // Photos

  const { items, loading, streamingMetadata, reload, applyUpdatedItemsInPlace } = useFolderMedia(
    rule.id,
    subfolderPath,
    onError,
  );
  const { canUndoMetadata, isSaving, showEditOutcome, runEdit, undoMetadata } = usePhotoEditOutcome(
    { t, applyUpdatedItemsInPlace, reload, onStatusNotice, onError },
  );
  const { insights, dismissedKeys, dismiss, forgetRotations } = useScanInsights({
    ruleID: rule.id,
    relativeSubfolderPath: subfolderPath,
    items: isBesideNativePhotos ? NO_PHOTOS : items,
    streamingMetadata,
  });

  const folderItems = useMemo(
    () => (subsetFilter ? items.filter(subsetFilter) : items),
    [items, subsetFilter],
  );
  const view = usePhotoView();
  const shown = useShownPhotos(
    folderItems,
    isBesideNativePhotos
      ? null
      : {
          ruleID: rule.id,
          relativeSubfolderPath: subfolderPath,
          among: subsetFilter ? folderItems.map((item) => item.filePath) : null,
          search: { text: searchQuery.trim(), tokens: searchTokens, filter },
          ...PHOTO_SORTS[view.sort],
          // The photos of an album come from many folders, and are shown together.
          groupsFolders: viewMode === "icons" && !album,
        },
    (error) => onError(errorMessage(error)),
  );
  const { sections, counts, suggestions: foundDetails, isReady } = shown;
  const nativeItems = useNativePhotos(isBesideNativePhotos, items);
  const visibleItems = isBesideNativePhotos ? nativeItems : shown.visibleItems;
  const filters = [
    { id: "all" as const, label: t.studioFilterAll },
    { id: "missingDate" as const, label: t.studioFilterMissingDate },
    { id: "missingPlace" as const, label: t.studioFilterMissingPlace },
    { id: "incomplete" as const, label: t.studioFilterIncomplete },
    { id: "favorites" as const, label: t.studioFilterFavorites },
  ].map((entry) => ({ ...entry, count: counts[entry.id] }));
  const indexOf = useMemo(
    () => new Map(visibleItems.map((item, index) => [item.filePath, index])),
    [visibleItems],
  );
  const knownPeople = useMemo(
    () => uniqueNames(items.flatMap(photoPeople)).sort((a, b) => a.localeCompare(b)),
    [items],
  );

  const selection = usePhotoSelection(items, visibleItems, scopeKey, isBesideNativePhotos);
  const { selectedItems, selectedPaths } = selection;
  useNativeSelection(isBesideNativePhotos, selectedPaths, selection.selectPaths);
  const draftPaths = useMemo(() => Array.from(selectedPaths), [selectedPaths]);
  const draft = usePhotoDraft(language, draftPaths, items);
  const typedDrafts = useTypedDrafts();
  const unsavedPaths = useMemo(
    () => new Set(Array.from(typedDrafts.values()).flatMap(({ filePaths }) => filePaths)),
    [typedDrafts],
  );
  const groupDraft = useMemo(() => {
    const drafts = Array.from(typedDrafts.values()).reverse();
    const isWaiting = ({ filePaths: paths }: TypedDraftDTO) =>
      paths.length > 1 && draftPaths.some((path) => paths.includes(path));
    return drafts.find(isWaiting) ?? null;
  }, [draftPaths, typedDrafts]);
  const describedItems = isBesideNativePhotos ? NO_PHOTOS : selectedItems;
  const suggestions = usePhotoSuggestions({
    ruleID: rule.id,
    relativeSubfolderPath: subfolderPath,
    selectedItems: describedItems,
    items,
    insights,
    dismissedKeys,
    lives,
  });
  const dateEstimate = useDateEstimate(
    isBesideNativePhotos ? null : selection.single,
    dismissedKeys,
    runCommand,
  );
  const eventPlace = useEventPlace(describedItems);
  const similar = useSimilarScenes(rule.id, subfolderPath);

  const exportItems = useMemo(
    () => (selectedItems.length > 0 ? selectedItems : visibleItems).filter(isLocalPhoto),
    [selectedItems, visibleItems],
  );

  // Loupe

  const openLoupe = useCallback(
    (filePath: string) => setLoupe({ paths: visibleItems.map((item) => item.filePath), filePath }),
    [visibleItems],
  );
  const loupeItems = useMemo(() => {
    if (!loupe) return [];
    const byPath = new Map(folderItems.map((item) => [item.filePath, item]));
    return loupe.paths.flatMap((path) => byPath.get(path) ?? []);
  }, [folderItems, loupe]);
  const loupeIndex = loupeItems.findIndex((item) => item.filePath === loupe?.filePath);
  const isPhotoOpen = loupeIndex !== -1;
  useEffect(() => {
    if (isBesideNativePhotos) void versoBridge.invoke("updateWindow", { isPhotoOpen });
  }, [isBesideNativePhotos, isPhotoOpen]);
  useEffect(() => {
    // The panel of the Mac app also writes the texts that wait.
    if (isBesideNativePhotos && isPhotoOpen) void reloadDrafts();
  }, [isBesideNativePhotos, isPhotoOpen]);

  // Edits

  const saveMetadata = (filePaths: string[], patch: MediaMetadataPatchDTO, notice: string) =>
    runEdit(
      () => versoBridge.invoke("applyMetadataBatch", { filePaths, patch }),
      (count) => fill(notice, { count }),
    );

  /** Goes to the photo after the saved ones, first to one that still misses a date or a place. */
  const selectNext = (saved: Set<string>) => {
    const isOther = (item: MediaMetadataDTO) => !saved.has(item.filePath);
    const lastSaved = visibleItems.map((item) => saved.has(item.filePath)).lastIndexOf(true);
    const after = visibleItems.slice(lastSaved + 1).filter(isOther);
    const next =
      after.find((item) => !hasPhotoDate(item) || !hasPhotoPlace(item)) ??
      after[0] ??
      visibleItems.find(isOther);
    if (!next) return;
    selection.moveTo(next);
  };

  const applyDraft = async (thenNext: boolean) => {
    const { patch, typedDate, place } = draft;
    if (!patch || selectedPaths.size === 0) return;
    const saved = new Set(selectedPaths);
    const outcome = await saveMetadata(Array.from(saved), patch, t.savedMetadataNotice);
    if (!outcome) return;
    if (outcome.allSaved) draft.markSaved();
    if (outcome.result.updatedCount > 0) {
      const label = [typedDate?.displayLabel, draftPlaceLabel(place)];
      void similar.lookFor(saved, patch, label.filter(Boolean).join(" · "));
    }
    if (thenNext && outcome.allSaved && visibleItems.length > 1) selectNext(saved);
  };

  /** Chooses the photos of a waiting text again, without the ones that left the folder. */
  const openGroupDraft = ({ filePaths: paths }: TypedDraftDTO) => {
    const present = paths.filter((path) => items.some((item) => item.filePath === path));
    carryDraft(paths, present);
    selection.selectPaths(present);
  };

  const applyToSimilarScenes = async () => {
    if (!similar.scenes) return;
    const { matches, patch } = similar.scenes;
    const paths = matches.map((match) => match.filePath);
    if (await saveMetadata(paths, patch, t.similarSceneAppliedNotice)) similar.dismiss();
  };

  const saveFaces = async (filePath: string, faceRegions: FaceRegionDTO[]) => {
    const named = faceRegions.filter((face) => face.name.trim()).length;
    const notice = fill(t.savedFacesNotice, { count: faceRegions.length, named });
    await saveMetadata([filePath], { faceRegions }, notice);
  };

  const rate = (photos: MediaMetadataDTO[], rating: number) => {
    // Videos have no field for stars that the other apps read.
    const rated = photos.filter((item) => item.mediaKind === "photo");
    if (rated.length === 0) return;
    const notice = rating === 0 ? t.unratedPhotosNotice : t.ratedPhotosNotice;
    const paths = rated.map((photo) => photo.filePath);
    void saveMetadata(paths, { rating }, fill(notice, { stars: rating }));
  };

  const rotate = async (filePaths: string[], degreesClockwise: number) => {
    if (filePaths.length === 0) return;
    const outcome = await runEdit(
      () => versoBridge.invoke("rotateMediaLossless", { filePaths, degreesClockwise }),
      (count) => fill(t.rotatedPhotosNotice, { count }),
    );
    if (outcome) forgetRotations(outcome.result.updatedItems ?? []);
  };

  // New files

  const exportPhotos = async (options: {
    format: PhotoExportFormat;
    maxDimensionPx: number | null;
    alignFilesystemDates: boolean;
  }) => {
    if (exportItems.length === 0) return;
    setIsExporting(true);
    try {
      const filePaths = exportItems.map((item) => item.filePath);
      const result = await versoBridge.invoke("exportPhotosNormalized", { filePaths, ...options });
      setIsExportOpen(false);
      if (result.failedCount > 0) {
        const reason = result.firstError ?? "";
        onError(fill(t.exportFailedNotice, { count: result.failedCount, reason }).trim());
      } else if (result.firstError) {
        onError(result.firstError);
      }
      if (result.exportedCount > 0) {
        const folder = result.destinationDirectory ?? t.exportChosenFolderLabel;
        onStatusNotice(fill(t.exportedPhotosNotice, { count: result.exportedCount, folder }));
      }
    } catch (error: unknown) {
      onError(errorMessage(error));
    } finally {
      setIsExporting(false);
    }
  };

  const splitScan = async (filePath: string) => {
    setIsSplitting(true);
    try {
      const { detectedCount, message } = await versoBridge.invoke("splitFlatbedScan", { filePath });
      if (detectedCount > 0) {
        onStatusNotice(fill(t.splitScanNotice, { count: detectedCount }));
        await reload(true);
      } else {
        onStatusNotice(message ?? t.splitScanNothingNotice);
      }
    } catch (error: unknown) {
      onError(errorMessage(error));
    } finally {
      setIsSplitting(false);
    }
  };

  const noteSavedCopy = (notice: string, outputPath: string) => {
    const name = outputPath.split(/[\\/]/).pop() ?? outputPath;
    onStatusNotice(fill(notice, { name }));
    void reload(true);
  };

  // Photos as files

  const files = usePhotoFiles({ rule, t, runCommand, onStatusNotice });
  const albumPhotos = useAlbums({ albums, t, runCommand, onStatusNotice });
  const folders = rule.discoveredSubfolders?.map((folder) => folder.relativePath) ?? [];
  const canMove = rule.targetMode === "subfolders";

  // A smart album chooses its photos itself.
  const removeFromAlbum =
    album && !album.search
      ? (filePaths: string[]) => {
          selection.clear();
          void albumPhotos.remove(album.id, filePaths);
        }
      : null;

  const sendToApplePhotos = async (filePaths: string[], albumName: string) => {
    onStatusNotice(fill(t.applePhotosSendingNotice, { count: filePaths.length }));
    try {
      const album = albumName || null;
      const result = await versoBridge.invoke("sendToApplePhotos", { filePaths, album });
      const { addedCount: added, updatedCount: updated, failedCount: failed } = result;
      if (failed > 0) {
        const reason = result.firstError ?? "";
        onError(fill(t.applePhotosFailedNotice, { count: failed, reason }).trim());
      }
      if (added + updated > 0) onStatusNotice(fill(t.applePhotosSentNotice, { added, updated }));
    } catch (error: unknown) {
      onError(errorMessage(error));
    }
  };

  const trashPhotos = async (filePaths: string[]) => {
    const removed = new Set(filePaths);
    const isOther = (item: MediaMetadataDTO) => !removed.has(item.filePath);
    const last = visibleItems.map(isOther).lastIndexOf(false);
    const next = visibleItems.slice(last + 1).find(isOther) ?? visibleItems.filter(isOther).at(-1);
    if (!(await files.trash(filePaths))) return;
    if (next) selection.moveTo(next);
    if (loupe) setLoupe(next ? { ...loupe, filePath: next.filePath } : null);
  };

  const rotatePhotos = (photos: MediaMetadataDTO[], degrees: number) => {
    const turning = photos.filter((item) => item.mediaKind === "photo");
    void rotate(
      turning.map((photo) => photo.filePath),
      degrees,
    );
  };

  const openPhotosWith = (filePaths: string[], appID?: string) => {
    versoBridge
      .invoke("openPhotosWith", { filePaths, appID })
      .catch((error: unknown) => onError(errorMessage(error)));
  };

  const loadOpenWithMenu = async (filePaths: string[]) => {
    const apps = await versoBridge
      .invoke("listPhotoApps", { filePaths })
      .catch((error: unknown) => {
        onError(errorMessage(error));
        return [];
      });
    const isMac = hasAppleServices();
    const habits = {
      setsDefaultApart: isMac,
      canChooseAnother: isMac || filePaths.length === 1,
    };
    return openWithMenu(apps, t, habits, (appID) => openPhotosWith(filePaths, appID));
  };

  const showPhotoMenu = (index: number, filePath: string, event: React.MouseEvent) => {
    event.preventDefault();
    const clicked = visibleItems[index];
    // Like the Finder: a click outside the selection starts a new one.
    const isInSelection = selectedPaths.has(filePath);
    if (!isInSelection) selection.moveTo(clicked);
    const photos = isInSelection ? selectedItems : [clicked];
    const paths = photos.map((photo) => photo.filePath);
    const items = photoMenu(photos.length, t, {
      open: () => openLoupe(filePath),
      quickLook: () => onQuickLook(filePath),
      reveal: () => {
        const shown = versoBridge.invoke("revealInFinder", { path: filePath });
        shown.catch((error: unknown) => onError(errorMessage(error)));
      },
      openWith: () => loadOpenWithMenu(paths),
      addToAlbum: () => setAlbumPaths(paths),
      askFamily: photos.some(isLocalPhoto) ? () => setIsAskingFamily(true) : undefined,
      sendToApplePhotos: hasAppleServices() ? () => setApplePhotosPaths(paths) : undefined,
      removeFromAlbum: removeFromAlbum ? () => removeFromAlbum(paths) : undefined,
      favorite: photos.some((photo) => photo.mediaKind === "photo")
        ? {
            isOn: photos.every(isFavorite),
            toggle: () => rate(photos, toggledFavorite(photos)),
          }
        : undefined,
      rename: () => setRenamedPhoto(clicked),
      move: canMove ? () => setMovedPaths(paths) : undefined,
      rotate: photos.some((photo) => photo.mediaKind === "photo")
        ? (degrees) => rotatePhotos(photos, degrees)
        : undefined,
      crop: isLocalPhoto(clicked) ? () => setCroppedPhoto(clicked) : undefined,
      exportCopies: photos.some(isLocalPhoto) ? () => setIsExportOpen(true) : undefined,
      trash: () => void trashPhotos(paths),
    });
    setMenu({ x: event.clientX, y: event.clientY, items });
  };

  /** The commands of the Photo menu and their shortcuts. */
  const runPhotoAction = (action: PhotoActionID) => {
    const [first] = selectedItems;
    if (!first) return;
    const paths = selectedItems.map((item) => item.filePath);
    switch (action) {
      case "open":
        return openLoupe(first.filePath);
      case "addToAlbum":
        return setAlbumPaths(paths);
      case "removeFromAlbum":
        return removeFromAlbum?.(paths);
      case "sendToApplePhotos":
        return setApplePhotosPaths(paths);
      case "askFamily":
        return setIsAskingFamily(true);
      case "export":
        return setIsExportOpen(true);
      case "toggleFavorite":
        return rate(selectedItems, toggledFavorite(selectedItems));
      case "rename":
        return selectedItems.length === 1 ? setRenamedPhoto(first) : undefined;
      case "move":
        return canMove ? setMovedPaths(paths) : undefined;
      case "rotateLeft":
        return rotatePhotos(selectedItems, 270);
      case "rotateRight":
        return rotatePhotos(selectedItems, 90);
      case "crop":
        return selectedItems.length === 1 && isLocalPhoto(first)
          ? setCroppedPhoto(first)
          : undefined;
      case "tagFaces":
        return setFaceTagPhoto(first);
      case "restoreColors":
        return setRestorePhoto(first);
      case "trash":
        return void trashPhotos(paths);
    }
  };
  const runPhotoActionRef = useLatest(runPhotoAction);
  const openSelectionWithRef = useLatest((appID?: string) => {
    if (selectedItems.length === 0) return;
    const paths = selectedItems.map((item) => item.filePath);
    openPhotosWith(paths, appID);
  });
  useEffect(
    () =>
      versoBridge.onMenuAction((event) => {
        if (event.action === "photoAction") runPhotoActionRef.current(event.value);
        if (event.action === "openPhotosWith") openSelectionWithRef.current(event.value);
      }),
    [runPhotoActionRef, openSelectionWithRef],
  );

  const selectedPhotoCount = selectedItems.length;
  const selectedFormatSamples = useMemo(() => formatSamples(selectedItems), [selectedItems]);
  // In its own screen, the Mac app counts them itself.
  const countsForWindow = hasNativeToolbar() && !isBesideNativePhotos;
  useEffect(() => {
    if (!countsForWindow) return;
    void versoBridge.invoke("updateWindow", { selectedPhotoCount, selectedFormatSamples });
  }, [countsForWindow, selectedPhotoCount, selectedFormatSamples]);
  useEffect(
    () => () => {
      if (countsForWindow)
        void versoBridge.invoke("updateWindow", {
          selectedPhotoCount: 0,
          selectedFormatSamples: [],
        });
    },
    [countsForWindow],
  );

  // Shortcuts of the contact sheet: Command-A, Space, Escape, Command-Return, Delete, F2.

  const isCovered = Boolean(
    faceTagPhoto ||
    loupe ||
    isExportOpen ||
    isAskingFamily ||
    restorePhoto ||
    croppedPhoto ||
    menu ||
    renamedPhoto ||
    movedPaths ||
    albumPaths ||
    applePhotosPaths ||
    isSavingSearch,
  );
  useWindowKeyDown((event) => {
    if (isCovered) return;
    const hasModifier = event.metaKey || event.ctrlKey;
    const run = (action: () => void) => {
      event.preventDefault();
      action();
    };
    // Works from every field of the inspector, the caption included.
    if (hasModifier && event.key === "Enter") {
      if (selectedPaths.size > 0 && draft.patch && !isSaving) run(() => void applyDraft(true));
      return;
    }
    if (isTyping(event)) return;
    if (hasModifier && !event.altKey && event.key.toLowerCase() === "a") {
      if (visibleItems.length > 0) run(selection.selectAllVisible);
    } else if (event.code === "Space" && !hasModifier && !event.altKey) {
      const first = visibleItems.find((item) => selectedPaths.has(item.filePath));
      if (first) run(() => openLoupe(first.filePath));
    } else if (event.key === "Escape" && selectedPaths.size > 0) {
      run(selection.clear);
    } else if (removeFromAlbum && selectedPaths.size > 0 && isDeleteKey(event)) {
      // Like in Apple Photos: in an album, this key never touches the files.
      run(() => removeFromAlbum([...selectedPaths]));
    } else if (selectedPaths.size > 0 && isTrashShortcut(event)) {
      run(() => runPhotoAction("trash"));
    } else if (event.key === "F2" && selectedPaths.size === 1) {
      run(() => runPhotoAction("rename"));
    } else {
      const rating = ratingForKey(event, selectedItems);
      if (rating !== null) run(() => rate(selectedItems, rating));
    }
  });

  const hasActiveSearch = searchQuery.trim().length > 0 || searchTokens.length > 0;

  const sectionHeader = ({ folder, photos }: (typeof sections)[number]) => {
    const paths = photos.map((item) => item.filePath);
    const isSelected = paths.every((path) => selectedPaths.has(path));
    return (
      <div className="studio-folder-section-header">
        <span className="studio-folder-section-title">
          {folder || t.studioRootFolderOption}
          <span className="meta-muted"> ({photos.length})</span>
        </span>
        <button
          type="button"
          className="btn btn-quiet"
          onClick={() => selection.setSelected(paths, !isSelected)}
        >
          {isSelected ? t.studioDeselectAll : t.studioSelectFolderButton}
        </button>
      </div>
    );
  };

  const banners = (
    <>
      {similar.scenes && (
        <SimilarScenesBanner
          scenes={similar.scenes}
          isApplying={isSaving}
          t={t}
          onApply={() => void applyToSimilarScenes()}
          onDismiss={similar.dismiss}
        />
      )}

      {!hidePeopleBanner && !album && folderItems.length > 0 && (
        <PeopleClusterBanner
          ruleID={rule.id}
          relativeSubfolderPath={subfolderPath}
          items={folderItems}
          streamingMetadata={streamingMetadata}
          knownPeopleNames={knownPeople}
          t={t}
          onQuickLook={onQuickLook}
          onBatchApplied={(result, notice) => void showEditOutcome(result, notice)}
          onError={onError}
        />
      )}
    </>
  );
  const inspector = (
    <StudioInspector
      selection={selection}
      draft={draft}
      groupDraft={groupDraft}
      onOpenGroupDraft={openGroupDraft}
      suggestions={suggestions}
      dateEstimate={dateEstimate}
      eventPlace={eventPlace}
      knownPeople={knownPeople}
      isSaving={isSaving}
      isSplitting={isSplitting}
      filesVersion={rule}
      language={language}
      t={t}
      onOpen={openLoupe}
      onOpenProof={onQuickLook}
      onTagFaces={setFaceTagPhoto}
      onCrop={setCroppedPhoto}
      onRestore={setRestorePhoto}
      onSplit={(filePath) => void splitScan(filePath)}
      onRotate={(degrees) => rotatePhotos(selectedItems, degrees)}
      onRate={(rating) => rate(selectedItems, rating)}
      onApply={(thenNext) => void applyDraft(thenNext)}
      onRemoveVoice={(filePath, voicePath) => void files.removeVoice(filePath, voicePath)}
      onDismiss={dismiss}
      onStatusNotice={onStatusNotice}
      onError={(error) => onError(errorMessage(error))}
    />
  );

  const layout = isBesideNativePhotos ? null : (
    <div className={`studio-layout ${isEditorVisible ? "" : "is-single"}`}>
      <div className="studio-grid-pane">
        <SmartSearchBar
          query={searchQuery}
          tokens={searchTokens}
          scope={searchScope}
          parentFolderName={rule.folderName}
          currentSubfolderPath={selectedSubfolderPath}
          suggestions={foundDetails}
          resultCount={visibleItems.length}
          t={t}
          inputRef={searchInputRef}
          onQueryChange={setSearchQuery}
          onTokensChange={setSearchTokens}
          onScopeChange={setSearchScope}
        />

        <div className="studio-toolbar">
          <div className="studio-toolbar-left">
            {!compactDrilldownMode && !album && (
              <FolderPathBar
                folderName={rule.folderName}
                relativePath={subfolderPath}
                t={t}
                onOpen={onSelectSubfolderPath}
              />
            )}
            <span className="studio-count-pill">
              {visibleItems.length}/{folderItems.length}
              {streamingMetadata ? " …" : ""}
            </span>
          </div>

          <div className="studio-toolbar-right">
            <FinderViewSwitcher value={viewMode} onChange={onChangeViewMode} t={t} />
            {canUndoMetadata && (
              <button
                type="button"
                className="btn btn-secondary studio-compact-btn"
                disabled={isSaving}
                onClick={() => void undoMetadata()}
              >
                ↩ {t.studioUndoMetadataButton}
              </button>
            )}
            {!album && (hasActiveSearch || filter !== "all") && (
              <button
                type="button"
                className="btn btn-secondary studio-compact-btn"
                onClick={() => setIsSavingSearch(true)}
              >
                {t.saveSearchAction}
              </button>
            )}
            {exportItems.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary studio-compact-btn"
                onClick={() => setIsExportOpen(true)}
              >
                <SfIcon name="square.and.arrow.up" size={13} />
                <span>
                  {t.exportToolbarButton} ({exportItems.length})
                </span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary studio-compact-btn"
              onClick={() => setIsAskingFamily(true)}
            >
              <SfIcon name="person.crop.circle" size={13} />
              <span>{t.familyTitle}</span>
            </button>
            {visibleItems.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary studio-compact-btn"
                onClick={selection.isAllVisible ? selection.clear : selection.selectAllVisible}
              >
                {selection.isAllVisible ? t.studioDeselectAll : t.studioSelectAll}
              </button>
            )}
          </div>
        </div>

        {folderItems.length > 0 && (
          <div className="studio-filter-bar">
            {filters.map(({ id, label, count }) => (
              <button
                key={id}
                type="button"
                className={`studio-filter-pill ${filter === id ? "is-active" : ""}`}
                onClick={() => setFilter(id)}
              >
                <span>{label}</span>
                <span className="studio-filter-count">{count}</span>
              </button>
            ))}
            <ViewOptions view={view} hasTiles={viewMode === "icons"} t={t} />
          </div>
        )}

        {banners}

        {(loading && items.length === 0) || (!isReady && folderItems.length > 0) ? (
          <div className="studio-empty">{t.loadingLabel}</div>
        ) : visibleItems.length === 0 ? (
          <div className="studio-empty">
            <div>
              {hasActiveSearch || openSearch
                ? t.searchNoResultsTitle
                : album
                  ? t.albumEmpty
                  : t.studioEmptyFolder}
            </div>
            {hasActiveSearch && selectedSubfolderPath !== null && searchScope === "current" && (
              <button
                type="button"
                className="btn btn-primary"
                style={{ marginTop: "10px" }}
                onClick={() => setSearchScope("parent")}
              >
                {t.searchExpandToParentAction} « {rule.folderName} »
              </button>
            )}
          </div>
        ) : viewMode !== "icons" ? (
          <MediaViewRenderer
            viewMode={viewMode}
            items={visibleItems}
            rootFolderName={rule.folderName}
            currentSubfolderPath={subfolderPath}
            selectedPaths={selectedPaths}
            language={language}
            t={t}
            onItemClick={selection.click}
            onQuickLook={openLoupe}
            onItemContextMenu={showPhotoMenu}
            cursorIndex={selection.cursorIndex}
            onNavigate={selection.moveCursor}
            isKeyboardActive={!isCovered}
          />
        ) : (
          <VirtualizedPhotoGrid
            scopeKey={`${rule.id}::${subfolderPath ?? "*"}`}
            minTileWidth={view.tileSize}
            cursorIndex={selection.cursorIndex}
            onMoveCursor={isCovered ? undefined : selection.moveCursor}
            sections={sections.map((section) => ({
              key: section.folder || "__root__",
              entries: section.photos.map((item) => ({
                item,
                flatIndex: indexOf.get(item.filePath) ?? 0,
              })),
              header: sections.length > 1 ? sectionHeader(section) : undefined,
            }))}
            renderTile={(item, index) => (
              <StudioTile
                key={item.filePath}
                item={item}
                tileSize={view.tileSize}
                isSelected={selectedPaths.has(item.filePath)}
                hasUnsavedText={unsavedPaths.has(item.filePath)}
                language={language}
                t={t}
                onClick={(event) => selection.click(index, item.filePath, event)}
                onOpen={() => openLoupe(item.filePath)}
                onContextMenu={(event) => showPhotoMenu(index, item.filePath, event)}
              />
            )}
          />
        )}
      </div>

      {isEditorVisible && <aside className="studio-editor-pane">{inspector}</aside>}
    </div>
  );

  return (
    <>
      {layout}

      {faceTagPhoto && (
        <FaceTagModal
          photo={faceTagPhoto}
          knownPeople={knownPeople}
          t={t}
          onClose={() => setFaceTagPhoto(null)}
          onSave={(faces) => saveFaces(faceTagPhoto.filePath, faces)}
        />
      )}

      {loupe && loupeIndex !== -1 && (
        <PhotoLoupeModal
          items={loupeItems}
          activeIndex={loupeIndex}
          language={language}
          t={t}
          defaultInspectorOpen={true}
          onChangeIndex={(index) => {
            const next = loupeItems[index];
            if (!next) return;
            setLoupe({ ...loupe, filePath: next.filePath });
            selection.selectOnly(next.filePath);
          }}
          onRotatePhoto={(filePath, degrees) => void rotate([filePath], degrees)}
          onRate={(photo, rating) => rate([photo], rating)}
          onOpenFaceTagModal={setFaceTagPhoto}
          onApplyMetadata={async (filePath, patch) => {
            const outcome = await saveMetadata([filePath], patch, t.savedMetadataNotice);
            return outcome?.allSaved ?? false;
          }}
          onNativeQuickLook={onQuickLook}
          onTrash={(filePath) => void trashPhotos([filePath])}
          onClose={() => setLoupe(null)}
        />
      )}

      {croppedPhoto && (
        <CropPhotoDialog
          photo={croppedPhoto}
          language={language}
          t={t}
          onClose={() => setCroppedPhoto(null)}
          onSavedCopy={(outputPath) => noteSavedCopy(t.croppedCopyNotice, outputPath)}
          onError={onError}
        />
      )}

      {restorePhoto && (
        <PhotoRestorationModal
          photo={restorePhoto}
          t={t}
          onClose={() => setRestorePhoto(null)}
          onSavedCopy={({ outputPath }) => noteSavedCopy(t.restoredCopyNotice, outputPath)}
          onError={onError}
        />
      )}

      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}

      {renamedPhoto && (
        <RenamePhotoDialog
          photo={renamedPhoto}
          t={t}
          onClose={() => setRenamedPhoto(null)}
          onRename={(name) => {
            setRenamedPhoto(null);
            void files.rename(renamedPhoto.filePath, name);
          }}
        />
      )}

      {albumPaths && (
        <AlbumPickerDialog
          photoCount={albumPaths.length}
          albums={albums}
          t={t}
          onClose={() => setAlbumPaths(null)}
          onPick={(albumID) => {
            setAlbumPaths(null);
            void albumPhotos.add(albumID, albumPaths);
          }}
          onCreate={(name) => {
            setAlbumPaths(null);
            void albumPhotos.create(name, albumPaths);
          }}
        />
      )}

      {applePhotosPaths && (
        <NameDialog
          title={fill(t.applePhotosTitle, { count: applePhotosPaths.length })}
          label={t.applePhotosAlbumLabel}
          placeholder={t.applePhotosAlbumLabel}
          hint={t.applePhotosHint}
          initialName={album?.name ?? ""}
          isOptional
          confirmLabel={t.applePhotosConfirm}
          t={t}
          onClose={() => setApplePhotosPaths(null)}
          onConfirm={(name) => {
            setApplePhotosPaths(null);
            void sendToApplePhotos(applePhotosPaths, name);
          }}
        />
      )}

      {isSavingSearch && (
        <NameDialog
          title={t.saveSearchTitle}
          label={t.albumNameLabel}
          hint={t.saveSearchHint}
          initialName=""
          confirmLabel={t.albumCreateConfirm}
          t={t}
          onClose={() => setIsSavingSearch(false)}
          onConfirm={(name) => {
            setIsSavingSearch(false);
            const search = { text: searchQuery.trim(), tokens: searchTokens, filter };
            void albumPhotos.saveSearch(name, search);
          }}
        />
      )}

      {movedPaths && (
        <MovePhotosDialog
          photoCount={movedPaths.length}
          folders={folders}
          t={t}
          onClose={() => setMovedPaths(null)}
          onMove={(folder) => {
            setMovedPaths(null);
            void files.move(movedPaths, folder);
          }}
          onMoveToNewFolder={(name) => {
            setMovedPaths(null);
            void files.moveToNewFolder(movedPaths, name);
          }}
        />
      )}

      {isAskingFamily && (
        <FamilyDialog
          filePaths={exportItems.map((item) => item.filePath)}
          knownPeople={knownPeople}
          language={language}
          t={t}
          onCreated={({ files: [file], photoCount, skippedCount }) => {
            setIsAskingFamily(false);
            const notice = skippedCount > 0 ? t.familyCreatedPartlyNotice : t.familyCreatedNotice;
            onStatusNotice(fill(notice, { count: photoCount, skipped: skippedCount }));
            const shown = versoBridge.invoke("revealInFinder", { path: file });
            shown.catch((error: unknown) => onError(errorMessage(error)));
          }}
          onSaved={(result) => {
            setIsAskingFamily(false);
            void showEditOutcome(result, fill(t.familySavedNotice, { count: result.updatedCount }));
          }}
          onClose={() => setIsAskingFamily(false)}
        />
      )}

      {isExportOpen && (
        <ExportPhotosDialog
          photoCount={exportItems.length}
          t={t}
          exporting={isExporting}
          onConfirm={(options) => void exportPhotos(options)}
          onClose={() => setIsExportOpen(false)}
        />
      )}
    </>
  );
}
