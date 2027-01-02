import { useCallback, useMemo, useRef, useState } from "react";
import { versoBridge } from "../bridge/client";
import { useFolderMedia } from "../hooks/useFolderMediaStore";
import { usePhotoDraft } from "../hooks/usePhotoDraft";
import { usePhotoEditOutcome } from "../hooks/usePhotoEditOutcome";
import { usePhotoFiles, type RunCommand } from "../hooks/usePhotoFiles";
import { usePhotoSelection } from "../hooks/usePhotoSelection";
import { useAlbums } from "../hooks/useAlbums";
import { useDismissals } from "../hooks/useDismissals";
import { useKnownPeople } from "../hooks/useKnownPeople";
import { useDateEstimate } from "../hooks/useDateEstimate";
import { useEventPlace } from "../hooks/useEventPlace";
import { usePhotoSuggestions } from "../hooks/usePhotoSuggestions";
import { usePhotoView } from "../hooks/usePhotoView";
import { useSavesAlone } from "../hooks/useSavesAlone";
import { useSimilarScenes } from "../hooks/useSimilarScenes";
import { isTyping, useWindowKeyDown } from "../hooks/useWindowKeyDown";
import { fill, grouped } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type {
  AlbumDTO,
  ApplyMetadataBatchResultDTO,
  Lives,
  FaceRegionDTO,
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  PhotoExportFormat,
  PhotoFilterID,
  PhotoSourceDTO,
  PhotoViewPayload,
  TypedDraftDTO,
  UILanguage,
} from "../types/domain";
import { openWithMenu, photoMenu } from "../utils/contextMenus";
import { errorMessage } from "../utils/errors";
import { followPaths } from "../utils/fileMoves";
import { mergeEditResults } from "../utils/photoEdits";
import type { SearchToken } from "../utils/photoSearch";
import { draftPlaceLabel } from "../utils/photoDraft";
import { usePhotoEditor } from "../utils/photoAppStore";
import { hasPhotoDate, hasPhotoPlace, isLocalPhoto, uniqueNames } from "../utils/photoFields";
import { PHOTO_SORTS } from "../utils/photoSort";
import { isFavorite, starsForKey, toggledFavorite, type StarsChange } from "../utils/rating";
import { ActionBar, type BarAction } from "./ActionBar";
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
import { SmartSearchBar, type SearchScope } from "./SmartSearchBar";
import { NameDialog } from "./NameDialog";
import { PersonYearsDialog } from "./PersonYearsDialog";
import { PersonDialog } from "./studio/PersonDialog";
import { AlbumPickerDialog } from "./studio/AlbumPickerDialog";
import { FolderPathBar } from "./studio/FolderPathBar";
import { MovePhotosDialog } from "./studio/MovePhotosDialog";
import { RenamePhotoDialog } from "./studio/RenamePhotoDialog";
import { SimilarScenesBanner } from "./studio/SimilarScenesBanner";
import { StudioInspector } from "./studio/StudioInspector";
import { StudioTile } from "./studio/StudioTile";
import { PhotoFilterBar } from "./studio/PhotoFilterBar";
import { ViewOptions } from "./studio/ViewOptions";
import { VirtualizedPhotoGrid } from "./VirtualizedPhotoGrid";
import { useChange, useScopedState } from "../hooks/useScopedState";
import { useShownPhotos } from "../hooks/useShownPhotos";
import { carryDraft, useTypedDrafts } from "../utils/draftStorage";

function isDeleteKey(event: KeyboardEvent): boolean {
  const hasModifier = event.ctrlKey || event.altKey || event.shiftKey;
  return !hasModifier && (event.key === "Delete" || event.key === "Backspace");
}

function starsNotice(change: StarsChange, count: number, t: TranslationCatalog): string {
  if ("favorite" in change) return change.favorite ? t.favoriteNotice : t.notFavoriteNotice;
  if (change.rating === 0) return t.unratedPhotosNotice;
  return fill(t.ratedPhotosNotice, { stars: change.rating, count });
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
  part?: Pick<PhotoViewPayload, "slice" | "among">;
  hidePeopleBanner?: boolean;
  compactDrilldownMode?: boolean;
  /** All the photos of this page have another person now, or nobody. */
  onPersonChanged?: (wrong: string, right: string) => void;
  /** Follows the button that shows the panel on the right. */
  isEditorVisible?: boolean;
  onQuickLook: (filePath: string) => void;
  runCommand: RunCommand;
  onStatusNotice: (message: string, canUndo?: boolean) => void;
  onError: (message: string) => void;
}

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
  part,
  hidePeopleBanner = false,
  compactDrilldownMode = false,
  onPersonChanged,
  isEditorVisible = true,
  onQuickLook,
  runCommand,
  onStatusNotice,
  onError,
}: VersoStudioProps) {
  const openSearch = album?.search;
  const [filter, setFilter] = useState<PhotoFilterID>(openSearch?.filter ?? "all");
  const [searchQuery, setSearchQuery] = useState(openSearch?.text ?? "");
  const [searchTokens, setSearchTokens] = useState<SearchToken[]>(openSearch?.tokens ?? []);
  const typedSearch = { text: searchQuery.trim(), tokens: searchTokens, filter };
  const isOtherSearch =
    openSearch != null &&
    (openSearch.text !== typedSearch.text ||
      openSearch.filter !== filter ||
      JSON.stringify(openSearch.tokens) !== JSON.stringify(searchTokens));
  const [taggedFaces, setTaggedFaces] = useState<{
    photo: MediaMetadataDTO;
    known: FaceRegionDTO[];
    firstID?: string;
  } | null>(null);
  const [correctedPaths, setCorrectedPaths] = useState<string[] | null>(null);
  const [isCorrectingYears, setIsCorrectingYears] = useState(false);
  const isSplitting = useRef(false);
  const [restorePhoto, setRestorePhoto] = useState<MediaMetadataDTO | null>(null);
  const [croppedPhoto, setCroppedPhoto] = useState<MediaMetadataDTO | null>(null);
  const [renamedPhoto, setRenamedPhoto] = useState<MediaMetadataDTO | null>(null);
  const [movedPaths, setMovedPaths] = useState<string[] | null>(null);
  const [albumPaths, setAlbumPaths] = useState<string[] | null>(null);
  const [isSavingSearch, setIsSavingSearch] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextMenuEntry[] } | null>(
    null,
  );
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
  const { isSaving, showEditOutcome, runEdit } = usePhotoEditOutcome({
    t,
    applyUpdatedItemsInPlace,
    reload,
    onStatusNotice,
    onError,
  });
  const { dismissedKeys, dismiss } = useDismissals();
  const view = usePhotoView();
  const shown = useShownPhotos(
    items,
    {
      ruleID: rule.id,
      relativeSubfolderPath: subfolderPath,
      ...part,
      search: { text: searchQuery.trim(), tokens: searchTokens, filter },
      ...PHOTO_SORTS[view.sort],
      // The photos of an album come from many folders, and are shown together.
      groupsFolders: viewMode === "icons" && !album,
    },
    (error) => onError(errorMessage(error)),
    useMemo(() => [items, lives, dismissedKeys], [dismissedKeys, items, lives]),
  );
  const { sections, visibleItems, counts, suggestions: foundDetails, isReady } = shown;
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
  const gridSections = useMemo(
    () =>
      sections.map(({ folder, photos }) => ({
        key: folder || "__root__",
        entries: photos.map((item) => ({ item, flatIndex: indexOf.get(item.filePath) ?? 0 })),
      })),
    [indexOf, sections],
  );
  const knownPeople = useKnownPeople(items, streamingMetadata);
  const knownPlaces = useMemo(
    () => uniqueNames(items.flatMap((item) => [item.sublocation ?? "", item.city ?? ""])),
    [items],
  );

  const selection = usePhotoSelection(items, visibleItems, scopeKey, shown.viewKey);
  const { selectedItems, selectedPaths } = selection;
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
  const suggestions = usePhotoSuggestions({
    ruleID: rule.id,
    relativeSubfolderPath: subfolderPath,
    selectedItems,
    items,
    dismissedKeys,
    lives,
  });
  const dateEstimate = useDateEstimate(selection.single, dismissedKeys, lives, runCommand);
  const eventPlace = useEventPlace(selectedItems);
  const similar = useSimilarScenes(rule.id, subfolderPath);

  const exportItems = useMemo(
    () => (selectedItems.length > 0 ? selectedItems : visibleItems).filter(isLocalPhoto),
    [selectedItems, visibleItems],
  );

  // Loupe

  // A photo that was renamed or moved stays in large. One that left the folder closes the view.
  const listed = loading ? null : items;
  useChange(listed, () => {
    if (!loupe || !listed) return;
    const present = listed.map((item) => item.filePath);
    const [filePath] = followPaths([loupe.filePath], present);
    const paths = followPaths(loupe.paths, present).map(
      (path, index) => path ?? loupe.paths[index],
    );
    setLoupe(filePath ? { filePath, paths } : null);
  });

  const openLoupe = useCallback(
    (filePath: string) => setLoupe({ paths: visibleItems.map((item) => item.filePath), filePath }),
    [visibleItems],
  );
  const loupeItems = useMemo(() => {
    if (!loupe) return [];
    const byPath = new Map(items.map((item) => [item.filePath, item]));
    return loupe.paths.flatMap((path) => byPath.get(path) ?? []);
  }, [items, loupe]);
  const loupeIndex = loupeItems.findIndex((item) => item.filePath === loupe?.filePath);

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

  const applyDraft = async (): Promise<boolean> => {
    const { patch, typedDate, place } = draft;
    if (!patch || selectedPaths.size === 0) return false;
    const saved = new Set(selectedPaths);
    draft.markSaving();
    const outcome = await saveMetadata(Array.from(saved), patch, t.savedMetadataNotice);
    if (!outcome) return false;
    if (outcome.allSaved) draft.markSaved();
    if (outcome.result.updatedCount > 0) {
      const label = [typedDate?.displayLabel, draftPlaceLabel(place)];
      void similar.lookFor(saved, patch, label.filter(Boolean).join(" · "));
    }
    return outcome.allSaved;
  };

  const [isStoryOpen, setIsStoryOpen] = useState(false);
  const isRefused = useSavesAlone(
    selection.single ? draft.patch : null,
    // The large view saves its own text.
    isSaving || isStoryOpen || loupe !== null,
    applyDraft,
  );

  /** What was typed is saved on the way. */
  const goToNext = async () => {
    const left = new Set(selectedPaths);
    if (draft.patch && !isSaving && !(await applyDraft())) return;
    selectNext(left);
  };

  /** Chooses the photos of a waiting text again, without the ones that left the folder. */
  const openGroupDraft = ({ filePaths: paths }: TypedDraftDTO) => {
    const present = paths.filter((path) => items.some((item) => item.filePath === path));
    carryDraft(paths, present);
    selection.selectPaths(present);
  };

  const applyToSimilarScenes = async () => {
    if (!similar.scenes) return;
    const { edits } = similar.scenes;
    const undoGroupID = crypto.randomUUID();
    const outcome = await runEdit(
      async () => {
        const results: ApplyMetadataBatchResultDTO[] = [];
        for (const edit of edits) {
          results.push(await versoBridge.invoke("applyMetadataBatch", { ...edit, undoGroupID }));
        }
        return mergeEditResults(results);
      },
      (count) => fill(t.similarSceneAppliedNotice, { count }),
    );
    if (outcome) similar.close();
  };

  const saveFaces = async (filePath: string, faceRegions: FaceRegionDTO[]) => {
    const named = faceRegions.filter((face) => face.name.trim()).length;
    const notice = fill(t.savedFacesNotice, { count: faceRegions.length, named });
    const outcome = await saveMetadata([filePath], { faceRegions }, notice);
    return outcome?.allSaved ?? false;
  };

  const tagFaces = (photo: MediaMetadataDTO, face?: FaceRegionDTO) => {
    const isInPanel = photo.filePath === selection.single?.filePath;
    setTaggedFaces({ photo, known: isInPanel ? suggestions.faces : [], firstID: face?.id });
  };

  const person = part?.slice?.kind === "person" ? part.slice.name : null;
  const correctPerson = async (from: string, to: string, filePaths: string[]) => {
    const isEverywhere = filePaths.length === visibleItems.length;
    const notice = fill(to ? t.changedNameNotice : t.removedNameNotice, { old: from, name: to });
    const outcome = await saveMetadata(filePaths, { personChange: { from, to } }, notice);
    if (isEverywhere && outcome?.allSaved) onPersonChanged?.(from, to);
    return (outcome?.result.updatedCount ?? 0) > 0;
  };

  const rate = (photos: MediaMetadataDTO[], change: StarsChange) => {
    // Videos have no field for stars that the other apps read.
    const rated = photos.filter((item) => item.mediaKind === "photo");
    if (rated.length === 0) return;
    const paths = rated.map((photo) => photo.filePath);
    void saveMetadata(paths, change, starsNotice(change, paths.length, t));
  };

  const rotate = async (filePaths: string[], degreesClockwise: number) => {
    if (filePaths.length === 0) return;
    await runEdit(
      () => versoBridge.invoke("rotateMediaLossless", { filePaths, degreesClockwise }),
      (count) => fill(t.rotatedPhotosNotice, { count }),
    );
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
    if (isSplitting.current) return;
    isSplitting.current = true;
    onStatusNotice(t.splittingScanNotice);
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
      isSplitting.current = false;
    }
  };

  const noteSavedCopy = (notice: string, outputPath: string) => {
    const name = outputPath.split(/[\\/]/).pop() ?? outputPath;
    onStatusNotice(fill(notice, { name }));
    void reload(true);
  };

  // Photos as files

  const files = usePhotoFiles({ rule, t, runCommand, onStatusNotice });
  const editor = usePhotoEditor();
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

  const editElsewhere = editor && {
    label: fill(t.editInApp, { app: editor.name }),
    run: (photos: MediaMetadataDTO[]) => {
      const paths = photos.filter(isLocalPhoto).map((photo) => photo.filePath);
      openPhotosWith(paths, editor.id);
    },
  };

  const loadOpenWithMenu = async (filePaths: string[]) => {
    const apps = await versoBridge
      .invoke("listPhotoApps", { filePaths })
      .catch((error: unknown) => {
        onError(errorMessage(error));
        return [];
      });
    const canChooseAnother = filePaths.length === 1;
    return openWithMenu(apps, t, canChooseAnother, (appID) => openPhotosWith(filePaths, appID));
  };

  const showPhotoMenu = (clicked: MediaMetadataDTO, event: React.MouseEvent) => {
    event.preventDefault();
    const { filePath } = clicked;
    const isPicture = clicked.mediaKind === "photo" && isLocalPhoto(clicked);
    // Like in Explorer: a click outside the selection starts a new one.
    const isInSelection = selectedPaths.has(filePath);
    if (!isInSelection) selection.moveTo(clicked);
    const photos = isInSelection ? selectedItems : [clicked];
    const paths = photos.map((photo) => photo.filePath);
    const items = photoMenu(photos.length, t, {
      open: loupe ? undefined : () => openLoupe(filePath),
      quickLook: () => onQuickLook(filePath),
      reveal: () => {
        const shown = versoBridge.invoke("revealInFinder", { path: filePath });
        shown.catch((error: unknown) => onError(errorMessage(error)));
      },
      openWith: () => loadOpenWithMenu(paths),
      editElsewhere:
        editElsewhere && photos.some(isLocalPhoto)
          ? { label: editElsewhere.label, run: () => editElsewhere.run(photos) }
          : undefined,
      addToAlbum: () => setAlbumPaths(paths),
      askFamily: photos.some(isLocalPhoto) ? () => setIsAskingFamily(true) : undefined,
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
      crop: isPicture ? () => setCroppedPhoto(clicked) : undefined,
      tagFaces: isPicture ? () => tagFaces(clicked) : undefined,
      changePerson: person ? () => setCorrectedPaths(paths) : undefined,
      restoreColors: isPicture ? () => setRestorePhoto(clicked) : undefined,
      splitScan: isPicture ? () => void splitScan(filePath) : undefined,
      exportCopies: photos.some(isLocalPhoto) ? () => setIsExportOpen(true) : undefined,
      trash: () => void trashPhotos(paths),
    });
    setMenu({ x: event.clientX, y: event.clientY, items });
  };

  // Shortcuts of the contact sheet: Ctrl+A, Space, Escape, Ctrl+Enter, Delete, F2.

  // The large view comes back after the dialog, at the same photo.
  const isInDialog = Boolean(
    taggedFaces ||
    correctedPaths ||
    isCorrectingYears ||
    isExportOpen ||
    isAskingFamily ||
    restorePhoto ||
    croppedPhoto ||
    renamedPhoto ||
    movedPaths ||
    albumPaths ||
    isSavingSearch,
  );
  const isCovered = isInDialog || loupe !== null || menu !== null;
  useWindowKeyDown((event) => {
    if (isCovered) return;
    const hasModifier = event.ctrlKey;
    const run = (action: () => void) => {
      event.preventDefault();
      action();
    };
    // Works from every field of the inspector, the caption included.
    if (hasModifier && event.key === "Enter") {
      if (selection.single) run(() => void goToNext());
      else if (selectedPaths.size > 0 && draft.patch && !isSaving) run(() => void applyDraft());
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
      // In an album, this key never touches the files.
      run(() => removeFromAlbum([...selectedPaths]));
    } else if (selectedPaths.size > 0 && event.key === "Delete" && !event.shiftKey) {
      run(() => void trashPhotos([...selectedPaths]));
    } else if (event.key === "F2" && selectedPaths.size === 1) {
      run(() => setRenamedPhoto(selection.single));
    } else {
      const stars = starsForKey(event, selectedItems);
      if (stars) run(() => rate(selectedItems, stars));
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

      {!hidePeopleBanner && !album && items.length > 0 && (
        <PeopleClusterBanner
          ruleID={rule.id}
          relativeSubfolderPath={subfolderPath}
          items={items}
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
      knownPlaces={knownPlaces}
      isSaving={isSaving}
      filesVersion={rule}
      language={language}
      t={t}
      onOpen={openLoupe}
      onOpenProof={onQuickLook}
      onTagFaces={tagFaces}
      onCrop={setCroppedPhoto}
      onRestore={setRestorePhoto}
      onRotate={(degrees) => rotatePhotos(selectedItems, degrees)}
      onRate={(change) => rate(selectedItems, change)}
      onApply={() => void applyDraft()}
      onNext={visibleItems.length > 1 ? () => void goToNext() : undefined}
      isRefused={isRefused}
      onHold={setIsStoryOpen}
      onRemoveVoice={(filePath, voicePath) => void files.removeVoice(filePath, voicePath)}
      onVoiceLost={() => void runCommand("getSnapshot", {})}
      onNotice={onStatusNotice}
      onDismiss={dismiss}
      onError={(error) => onError(errorMessage(error))}
    />
  );

  const actions: BarAction[] = [];
  if (person && visibleItems.length > 0) {
    const chosen = Array.from(selectedPaths);
    actions.push({
      id: "correctPerson",
      label:
        chosen.length > 0
          ? fill(t.isNotPersonAction, { name: person })
          : t.changeNameEverywhereAction,
      onSelect: () =>
        setCorrectedPaths(chosen.length > 0 ? chosen : visibleItems.map((item) => item.filePath)),
    });
    if (chosen.length === 0) {
      actions.push({
        id: "personYears",
        label: t.birthAndContactAction,
        onSelect: () => setIsCorrectingYears(true),
      });
    }
  }
  if (album && openSearch && isOtherSearch) {
    actions.push({
      id: "updateAlbum",
      label: t.updateAlbumAction,
      isDisabled: !hasActiveSearch && filter === "all",
      onSelect: () => void albumPhotos.updateSearch(album, typedSearch),
    });
  }
  if (!album && (hasActiveSearch || filter !== "all")) {
    actions.push({
      id: "saveSearch",
      label: t.saveSearchAction,
      onSelect: () => setIsSavingSearch(true),
    });
  }
  if (exportItems.length > 0) {
    actions.push({
      id: "export",
      title: fill(t.exportToolbarButton, { count: exportItems.length }),
      icon: "square.and.arrow.up",
      onSelect: () => setIsExportOpen(true),
    });
  }
  if (visibleItems.length > 0) {
    actions.push({
      id: "select",
      title: selection.isAllVisible ? t.studioDeselectAll : t.studioSelectAll,
      icon: "checkmark.circle",
      isOn: selection.isAllVisible,
      onSelect: selection.isAllVisible ? selection.clear : selection.selectAllVisible,
    });
  }
  actions.push({
    id: "family",
    title: t.familyAction,
    icon: "text.bubble",
    onSelect: () => setIsAskingFamily(true),
  });

  const layout = (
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
          {/* The title already names the folder when it is open whole. */}
          {!compactDrilldownMode && !album && subfolderPath && (
            <FolderPathBar
              folderName={rule.folderName}
              relativePath={subfolderPath}
              t={t}
              onOpen={onSelectSubfolderPath}
            />
          )}
          <span className="studio-count-pill">
            {grouped(visibleItems.length)} / {grouped(counts.all)}
            {streamingMetadata ? " …" : ""}
          </span>
          <ActionBar actions={actions} t={t} />
          <FinderViewSwitcher value={viewMode} onChange={onChangeViewMode} t={t} />
        </div>

        {items.length > 0 && (
          <div className="studio-filter-bar">
            <PhotoFilterBar filters={filters} value={filter} t={t} onChange={setFilter} />
            <ViewOptions view={view} hasTiles={viewMode === "icons"} t={t} />
          </div>
        )}

        {banners}

        {(loading && items.length === 0) || (!isReady && items.length > 0) ? (
          <div className="studio-empty">{t.loadingLabel}</div>
        ) : visibleItems.length === 0 ? (
          <div className="studio-empty">
            <div>
              {hasActiveSearch || openSearch
                ? t.searchNoResultsTitle
                : filter !== "all"
                  ? t.studioNothingInFilter
                  : album
                    ? t.albumEmpty
                    : t.studioEmptyFolder}
            </div>
            {filter !== "all" && !openSearch && (
              <button
                type="button"
                className="btn"
                style={{ marginTop: "10px" }}
                onClick={() => setFilter("all")}
              >
                {t.studioShowAllPhotos}
              </button>
            )}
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
            onItemContextMenu={(index, _, event) => showPhotoMenu(visibleItems[index], event)}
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
            sections={gridSections}
            renderHeader={
              sections.length > 1 ? (index) => sectionHeader(sections[index]) : undefined
            }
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
                onContextMenu={(event) => showPhotoMenu(item, event)}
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

      {person && correctedPaths && (
        <PersonDialog
          wrongName={person}
          photoCount={correctedPaths.length}
          knownPeople={knownPeople}
          t={t}
          onConfirm={(name) => correctPerson(person, name, correctedPaths)}
          onClose={() => setCorrectedPaths(null)}
        />
      )}

      {person && isCorrectingYears && (
        <PersonYearsDialog
          name={person}
          t={t}
          runCommand={runCommand}
          onError={onError}
          onClose={() => setIsCorrectingYears(false)}
        />
      )}

      {taggedFaces && (
        <FaceTagModal
          photo={taggedFaces.photo}
          knownFaces={taggedFaces.known}
          firstFaceID={taggedFaces.firstID}
          knownPeople={knownPeople}
          t={t}
          onClose={() => setTaggedFaces(null)}
          onSave={(faces) => saveFaces(taggedFaces.photo.filePath, faces)}
        />
      )}

      {loupe && loupeIndex !== -1 && !isInDialog && (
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
          onRate={(photo, change) => rate([photo], change)}
          onTagFaces={tagFaces}
          onCrop={setCroppedPhoto}
          onRestore={setRestorePhoto}
          onContextMenu={showPhotoMenu}
          onApplyMetadata={async (filePath, patch) => {
            const outcome = await saveMetadata([filePath], patch, t.savedMetadataNotice);
            return outcome?.allSaved ?? false;
          }}
          editElsewhere={editElsewhere}
          onPlayVideo={onQuickLook}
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
          onRename={async (name) => (await files.rename(renamedPhoto.filePath, name)) !== null}
        />
      )}

      {albumPaths && (
        <AlbumPickerDialog
          photoCount={albumPaths.length}
          albums={albums}
          t={t}
          onClose={() => setAlbumPaths(null)}
          onPick={(albumID) => albumPhotos.add(albumID, albumPaths)}
          onCreate={(name) => albumPhotos.create(name, albumPaths)}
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
          onConfirm={(name) => albumPhotos.saveSearch(name, typedSearch)}
        />
      )}

      {movedPaths && (
        <MovePhotosDialog
          photoCount={movedPaths.length}
          folders={folders}
          t={t}
          onClose={() => setMovedPaths(null)}
          onMove={async (folder) => (await files.move(movedPaths, folder)) !== null}
          onMoveToNewFolder={async (name) =>
            (await files.moveToNewFolder(movedPaths, name)) !== null
          }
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
