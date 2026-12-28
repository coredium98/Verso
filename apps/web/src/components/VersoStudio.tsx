import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { versoBridge } from "../bridge/client";
import { useFolderMedia } from "../hooks/useFolderMediaStore";
import { draftPlaceLabel, usePhotoDraft } from "../hooks/usePhotoDraft";
import { usePhotoEditOutcome } from "../hooks/usePhotoEditOutcome";
import { usePhotoSelection } from "../hooks/usePhotoSelection";
import { usePhotoSuggestions } from "../hooks/usePhotoSuggestions";
import { useScanInsights } from "../hooks/useScanInsights";
import { useSimilarScenes } from "../hooks/useSimilarScenes";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type {
  FaceRegionDTO,
  FolderRuleDTO,
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  PhotoExportFormat,
  UILanguage,
} from "../types/domain";
import { errorMessage } from "../utils/errors";
import { filterMediaBySearch, type SearchToken } from "../utils/mediaSearch";
import {
  hasPhotoDate,
  hasPhotoPlace,
  isLocalPhoto,
  isPhotoIncomplete,
  photoPeople,
  uniqueNames,
} from "../utils/photoFields";
import { ExportPhotosDialog } from "./ExportPhotosDialog";
import { FaceTagModal } from "./FaceTagModal";
import { FinderViewSwitcher, type FinderViewMode } from "./FinderViewSwitcher";
import { MediaViewRenderer } from "./MediaViewRenderer";
import { PeopleClusterBanner } from "./PeopleClusterBanner";
import { PhotoLoupeModal } from "./PhotoLoupeModal";
import { PhotoRestorationModal } from "./PhotoRestorationModal";
import { SfIcon } from "./SfIcons";
import { SmartSearchBar, type SearchScope } from "./SmartSearchBar";
import { FolderPathBar } from "./studio/FolderPathBar";
import { SimilarScenesBanner } from "./studio/SimilarScenesBanner";
import { StudioInspector } from "./studio/StudioInspector";
import { StudioTile } from "./studio/StudioTile";
import { VirtualizedPhotoGrid } from "./VirtualizedPhotoGrid";

const FILTERS = {
  all: () => true,
  missingDate: (item: MediaMetadataDTO) => !hasPhotoDate(item),
  missingPlace: (item: MediaMetadataDTO) => !hasPhotoPlace(item),
  incomplete: isPhotoIncomplete,
};
type StudioFilter = keyof typeof FILTERS;

interface VersoStudioProps {
  rule: FolderRuleDTO;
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
  onQuickLook: (filePath: string) => void;
  onStatusNotice: (message: string) => void;
  onError: (message: string) => void;
}

/** The contact sheet of a folder, with the form that dates, places and tells its photos. */
export function VersoStudio({
  rule,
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
  onQuickLook,
  onStatusNotice,
  onError,
}: VersoStudioProps) {
  const [filter, setFilter] = useState<StudioFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchTokens, setSearchTokens] = useState<SearchToken[]>([]);
  const [searchScope, setSearchScope] = useState<SearchScope>("current");
  const [faceTagPhoto, setFaceTagPhoto] = useState<MediaMetadataDTO | null>(null);
  const [restorePhoto, setRestorePhoto] = useState<MediaMetadataDTO | null>(null);
  const [isSplitting, setIsSplitting] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  // The loupe keeps the list it was opened with: saving a date under the "No date" filter
  // must not move the other photos.
  const [loupe, setLoupe] = useState<{ paths: string[]; filePath: string } | null>(null);

  const scopeKey = `${rule.id}::${selectedSubfolderPath ?? ""}`;
  useEffect(() => setSearchScope("current"), [scopeKey]);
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
  const { insights, dismissedKeys, dismiss, dismissScanSuggestion, forgetRotations } =
    useScanInsights({
      ruleID: rule.id,
      relativeSubfolderPath: subfolderPath,
      items,
      streamingMetadata,
    });

  const folderItems = useMemo(
    () => (subsetFilter ? items.filter(subsetFilter) : items),
    [items, subsetFilter],
  );
  const visibleItems = useMemo(
    () =>
      filterMediaBySearch(folderItems.filter(FILTERS[filter]), searchQuery, searchTokens, insights),
    [filter, folderItems, insights, searchQuery, searchTokens],
  );
  const filters = useMemo(
    () =>
      [
        { id: "all" as const, label: t.studioFilterAll },
        { id: "missingDate" as const, label: t.studioFilterMissingDate },
        { id: "missingPlace" as const, label: t.studioFilterMissingPlace },
        { id: "incomplete" as const, label: t.studioFilterIncomplete },
      ].map((entry) => ({ ...entry, count: folderItems.filter(FILTERS[entry.id]).length })),
    [folderItems, t],
  );
  const sections = useMemo(() => {
    const byFolder = new Map<string, Array<{ item: MediaMetadataDTO; flatIndex: number }>>();
    visibleItems.forEach((item, flatIndex) => {
      const folder = item.relativeFolder ?? "";
      const entries = byFolder.get(folder);
      if (entries) entries.push({ item, flatIndex });
      else byFolder.set(folder, [{ item, flatIndex }]);
    });
    return Array.from(byFolder, ([folder, entries]) => ({ folder, entries }));
  }, [visibleItems]);
  const knownPeople = useMemo(
    () => uniqueNames(items.flatMap(photoPeople)).sort((a, b) => a.localeCompare(b)),
    [items],
  );

  const selection = usePhotoSelection(items, visibleItems, scopeKey);
  const { selectedItems, selectedPaths } = selection;
  const draft = usePhotoDraft(language);
  const suggestions = usePhotoSuggestions({
    selectedItems,
    folderItems,
    insights,
    dismissedKeys,
    language,
  });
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
    draft.clear();
  };

  const applyDraft = async (thenNext: boolean) => {
    const { patch, parsedDate, place } = draft;
    if (!patch || selectedPaths.size === 0) return;
    const saved = new Set(selectedPaths);
    const outcome = await saveMetadata(Array.from(saved), patch, t.savedMetadataNotice);
    if (!outcome) return;
    draft.rememberSaved();
    if (outcome.result.updatedCount > 0) {
      const label = [parsedDate?.displayLabel, draftPlaceLabel(place)];
      void similar.lookFor(saved, patch, label.filter(Boolean).join(" · "));
    }
    if (thenNext && outcome.allSaved && visibleItems.length > 1) selectNext(saved);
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
      if (result.exportedCount > 0) {
        const folder = result.destinationDirectory ?? t.exportChosenFolderLabel;
        onStatusNotice(fill(t.exportedPhotosNotice, { count: result.exportedCount, folder }));
      } else if (result.firstError) {
        onError(result.firstError);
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

  // Shortcuts of the contact sheet: Command-A, Space, Escape, Command-Return.

  const handleKey = (event: KeyboardEvent) => {
    if (faceTagPhoto || loupe || isExportOpen) return;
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
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (hasModifier && !event.altKey && event.key.toLowerCase() === "a") {
      if (visibleItems.length > 0) run(selection.selectAllVisible);
    } else if (event.code === "Space" && !hasModifier && !event.altKey) {
      const first = visibleItems.find((item) => selectedPaths.has(item.filePath));
      if (first) run(() => openLoupe(first.filePath));
    } else if (event.key === "Escape" && selectedPaths.size > 0) {
      run(selection.clear);
    }
  };
  const handleKeyRef = useRef(handleKey);
  useEffect(() => {
    handleKeyRef.current = handleKey;
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => handleKeyRef.current(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const hasActiveSearch = searchQuery.trim().length > 0 || searchTokens.length > 0;

  const sectionHeader = ({ folder, entries }: (typeof sections)[number]) => {
    const paths = entries.map(({ item }) => item.filePath);
    const isSelected = paths.every((path) => selectedPaths.has(path));
    return (
      <div className="studio-folder-section-header">
        <span className="studio-folder-section-title">
          {folder || t.studioRootFolderOption}
          <span className="meta-muted"> ({entries.length})</span>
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

  return (
    <div className="studio-layout">
      <div className="studio-grid-pane">
        <SmartSearchBar
          query={searchQuery}
          tokens={searchTokens}
          scope={searchScope}
          parentFolderName={rule.folderName}
          currentSubfolderPath={selectedSubfolderPath}
          items={folderItems}
          resultCount={visibleItems.length}
          language={language}
          t={t}
          inputRef={searchInputRef}
          onQueryChange={setSearchQuery}
          onTokensChange={setSearchTokens}
          onScopeChange={setSearchScope}
        />

        <div className="studio-toolbar">
          <div className="studio-toolbar-left">
            {!compactDrilldownMode && (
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
          </div>
        )}

        {similar.scenes && (
          <SimilarScenesBanner
            scenes={similar.scenes}
            isApplying={isSaving}
            t={t}
            onApply={() => void applyToSimilarScenes()}
            onDismiss={similar.dismiss}
          />
        )}

        {!hidePeopleBanner && folderItems.length > 0 && (
          <PeopleClusterBanner
            ruleID={rule.id}
            relativeSubfolderPath={subfolderPath}
            items={folderItems}
            streamingMetadata={streamingMetadata}
            knownPeopleNames={knownPeople}
            language={language}
            t={t}
            variant="compact"
            onQuickLook={onQuickLook}
            onBatchApplied={(result, notice) => void showEditOutcome(result, notice)}
            onError={onError}
          />
        )}

        {loading && items.length === 0 ? (
          <div className="studio-empty">{t.loadingLabel}</div>
        ) : visibleItems.length === 0 ? (
          <div className="studio-empty">
            <div>{hasActiveSearch ? t.searchNoResultsTitle : t.studioEmptyFolder}</div>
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
            onNavigate={selection.selectOnly}
          />
        ) : (
          <VirtualizedPhotoGrid
            scopeKey={`${rule.id}::${subfolderPath ?? "*"}`}
            sections={sections.map((section) => ({
              key: section.folder || "__root__",
              entries: section.entries,
              header: sections.length > 1 ? sectionHeader(section) : undefined,
            }))}
            renderTile={(item, index) => (
              <StudioTile
                key={item.filePath}
                item={item}
                isSelected={selectedPaths.has(item.filePath)}
                language={language}
                t={t}
                onClick={(event) => selection.click(index, item.filePath, event)}
                onOpen={() => openLoupe(item.filePath)}
              />
            )}
          />
        )}
      </div>

      <aside className="studio-editor-pane">
        <StudioInspector
          selection={selection}
          draft={draft}
          suggestions={suggestions}
          knownPeople={knownPeople}
          isSaving={isSaving}
          isSplitting={isSplitting}
          language={language}
          t={t}
          onOpen={openLoupe}
          onTagFaces={setFaceTagPhoto}
          onRestore={setRestorePhoto}
          onSplit={(filePath) => void splitScan(filePath)}
          onRotate={(degrees) => {
            const photos = selectedItems.filter((item) => item.mediaKind === "photo");
            void rotate(
              photos.map((photo) => photo.filePath),
              degrees,
            );
          }}
          onApply={(thenNext) => void applyDraft(thenNext)}
          onDismissScan={dismissScanSuggestion}
          onDismiss={dismiss}
          onStatusNotice={onStatusNotice}
          onError={(error) => onError(errorMessage(error))}
        />
      </aside>

      {faceTagPhoto && (
        <FaceTagModal
          photo={faceTagPhoto}
          knownPeople={knownPeople}
          language={language}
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
          onOpenFaceTagModal={setFaceTagPhoto}
          onApplyMetadata={async (filePath, patch) => {
            const outcome = await saveMetadata([filePath], patch, t.savedMetadataNotice);
            return outcome?.allSaved ?? false;
          }}
          onNativeQuickLook={onQuickLook}
          onClose={() => setLoupe(null)}
        />
      )}

      {restorePhoto && (
        <PhotoRestorationModal
          photo={restorePhoto}
          t={t}
          onClose={() => setRestorePhoto(null)}
          onSavedCopy={({ outputPath }) => {
            const name = outputPath.split(/[\\/]/).pop() ?? outputPath;
            onStatusNotice(fill(t.restoredCopyNotice, { name }));
            void reload(true);
          }}
          onError={onError}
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
    </div>
  );
}
