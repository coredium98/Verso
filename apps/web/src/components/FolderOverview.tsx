import { useCallback, useMemo, useState } from "react";
import { useFolderMedia } from "../hooks/useFolderMediaStore";
import type { RunCommand } from "../hooks/usePhotoFiles";
import { useBirthYears } from "../hooks/useBirthYears";
import { useImpossibleDates } from "../hooks/useImpossibleDates";
import { usePeopleAnalysis } from "../hooks/usePeopleAnalysis";
import { usePhotoEditOutcome } from "../hooks/usePhotoEditOutcome";
import { usePrintedDates } from "../hooks/usePrintedDates";
import { useSameEvents } from "../hooks/useSameEvents";
import { useScanInsights } from "../hooks/useScanInsights";
import { useTodoProgress } from "../hooks/useTodoProgress";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { AlbumDTO, Lives, FolderRuleDTO, MediaMetadataDTO, UILanguage } from "../types/domain";
import { computeFolderStats, isInSlice, sliceTitle, type FolderSlice } from "../utils/folderStats";
import type { FinderViewMode } from "./FinderViewSwitcher";
import { OfflineGeoMap } from "./OfflineGeoMap";
import { BarList } from "./overview/BarList";
import { DecadeTimeline } from "./overview/DecadeTimeline";
import { DuplicateGroups } from "./overview/DuplicateGroups";
import { FolderTodo } from "./overview/FolderTodo";
import { PeoplePortraits } from "./overview/PeoplePortraits";
import { SouvenirBookButton } from "./overview/SouvenirBookButton";
import { StatCards } from "./overview/StatCards";
import { VersoStudio } from "./VersoStudio";
import { useScopedState } from "../hooks/useScopedState";

const MAX_PLACES = 12;

interface FolderOverviewProps {
  rule: FolderRuleDTO;
  albums: AlbumDTO[];
  lives: Lives;
  selectedSubfolderPath: string | null;
  onSelectSubfolderPath?: (path: string | null) => void;
  viewMode?: FinderViewMode;
  onChangeViewMode?: (mode: FinderViewMode) => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  language: UILanguage;
  t: TranslationCatalog;
  onQuickLook: (filePath: string) => void;
  onOpenStudio: () => void;
  runCommand: RunCommand;
  onStatusNotice: (message: string, canUndo?: boolean) => void;
  onError: (message: string) => void;
}

/** What a folder holds: who, when, where, and what is still missing. */
export function FolderOverview({
  rule,
  albums,
  lives,
  selectedSubfolderPath,
  onSelectSubfolderPath = () => {},
  viewMode,
  onChangeViewMode,
  searchInputRef,
  language,
  t,
  onQuickLook,
  onOpenStudio,
  runCommand,
  onStatusNotice,
  onError,
}: FolderOverviewProps) {
  const scope = `${rule.id}::${selectedSubfolderPath ?? ""}`;
  const [slice, setSlice] = useScopedState<FolderSlice | null>(scope, null);
  const progress = useTodoProgress(scope);
  const [ownViewMode, setOwnViewMode] = useState<FinderViewMode>("icons");

  const { items, loading, streamingMetadata, reload, applyUpdatedItemsInPlace } = useFolderMedia(
    rule.id,
    selectedSubfolderPath,
    onError,
  );
  const { canUndoMetadata, isSaving, showEditOutcome, undoMetadata } = usePhotoEditOutcome({
    t,
    applyUpdatedItemsInPlace,
    reload,
    onStatusNotice,
    onError,
  });
  const folder = {
    ruleID: rule.id,
    relativeSubfolderPath: selectedSubfolderPath,
    items,
    streamingMetadata,
  };
  const scans = useScanInsights(folder);
  const printedDates = usePrintedDates({
    ...folder,
    dismissedKeys: scans.dismissedKeys,
  });
  const stats = useMemo(() => computeFolderStats(items), [items]);
  const knownPeople = useMemo(() => stats.people.map(({ name }) => name), [stats]);

  const people = usePeopleAnalysis({ ...folder, onError });
  const births = useBirthYears({
    ...folder,
    lives,
    peopleNames: knownPeople,
    dismissedKeys: scans.dismissedKeys,
    dismiss: scans.dismiss,
    onError,
  });

  const sameEvents = useSameEvents({
    ...folder,
    dismissedKeys: scans.dismissedKeys,
    dismiss: scans.dismiss,
  });

  const undo = async () => {
    await undoMetadata();
    // Names that were taken back leave faces without a name.
    await people.analyze();
  };

  const impossibleDates = useImpossibleDates(folder, lives);
  const isInOpenSlice = useCallback(
    (item: MediaMetadataDTO) => slice === null || isInSlice(item, slice, impossibleDates),
    [impossibleDates, slice],
  );
  const sliceItems = useMemo(() => items.filter(isInOpenSlice), [isInOpenSlice, items]);

  const scopeTitle = selectedSubfolderPath
    ? `${rule.folderName} / ${selectedSubfolderPath}`
    : rule.folderName;

  if (loading && items.length === 0) {
    return <div className="studio-empty">{t.loadingLabel}</div>;
  }

  const bookButton = (title: string, subtitle: string) => (
    <SouvenirBookButton
      items={sliceItems}
      title={title}
      subtitle={subtitle}
      language={language}
      t={t}
      onStatusNotice={onStatusNotice}
      onError={onError}
    />
  );

  if (slice) {
    const title = sliceTitle(slice, t);
    return (
      <div className="overview-container overview-drilldown-shell">
        <div className="overview-drilldown-bar">
          <button type="button" className="btn btn-secondary" onClick={() => setSlice(null)}>
            {t.overviewBackToSummary}
          </button>
          <div className="overview-drilldown-title">
            <strong>{title}</strong>
            <span className="meta-muted">
              {" "}
              · {fill(t.photoCountLabel, { count: sliceItems.length })}
            </span>
          </div>
          <div className="pane-actions">
            {bookButton(title, scopeTitle)}
            <button type="button" className="btn btn-quiet" onClick={onOpenStudio}>
              {t.tabVersoStudio}
            </button>
          </div>
        </div>

        <div className="overview-drilldown-workspace" data-testid="overview-drilldown-studio">
          <VersoStudio
            rule={rule}
            albums={albums}
            lives={lives}
            selectedSubfolderPath={selectedSubfolderPath}
            onSelectSubfolderPath={onSelectSubfolderPath}
            viewMode={viewMode ?? ownViewMode}
            onChangeViewMode={onChangeViewMode ?? setOwnViewMode}
            searchInputRef={searchInputRef}
            subsetFilter={isInOpenSlice}
            hidePeopleBanner={true}
            compactDrilldownMode={true}
            language={language}
            t={t}
            runCommand={runCommand}
            onQuickLook={onQuickLook}
            onStatusNotice={onStatusNotice}
            onError={onError}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="overview-container">
      <div className="overview-scope-header">
        <div>
          <h2 className="overview-scope-title">{scopeTitle}</h2>
          <span className="form-row-hint">
            {stats.dateRange ? `${stats.dateRange} · ` : ""}
            {fill(t.photoCountLabel, { count: stats.total })}
            {streamingMetadata ? ` · ${t.readingPhotosLabel}` : ""}
          </span>
        </div>
        <div className="pane-actions">
          {canUndoMetadata && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={isSaving}
              onClick={() => void undo()}
            >
              ↩ {t.studioUndoMetadataButton}
            </button>
          )}
          {bookButton(scopeTitle, stats.dateRange ?? "")}
          <button type="button" className="btn btn-secondary" onClick={onOpenStudio}>
            {t.tabVersoStudio}
          </button>
        </div>
      </div>

      <StatCards
        stats={stats}
        streamingMetadata={streamingMetadata}
        t={t}
        onOpen={(id) => setSlice({ kind: "todo", id })}
      />

      <FolderTodo
        folder={folder}
        stats={stats}
        lives={lives}
        impossibleDates={impossibleDates}
        progress={progress}
        scans={scans}
        printedDates={printedDates}
        sameEvents={sameEvents}
        people={people}
        births={births}
        language={language}
        t={t}
        runCommand={runCommand}
        onQuickLook={onQuickLook}
        onShowImpossibleDates={() => setSlice({ kind: "todo", id: "impossibleDate" })}
        onEdited={(result, notice) => void showEditOutcome(result, notice)}
        onReloadNeeded={() => reload(true)}
        onStatusNotice={onStatusNotice}
        onError={onError}
      />

      <h3 className="overview-group-title">{t.overviewExplore}</h3>

      <PeoplePortraits
        people={stats.people}
        analysis={people}
        t={t}
        onOpen={(name) => setSlice({ kind: "person", name })}
      />

      <div className="overview-two-col">
        <BarList
          icon="calendar"
          heading={t.overviewDatesHeading}
          emptyText={t.overviewNoDatesYet}
          rows={stats.years.map(({ year, count }) => ({ id: year, label: year, count }))}
          total={stats.total}
          onOpen={(year) => setSlice({ kind: "year", year })}
        />
        <BarList
          icon="mappin.and.ellipse"
          heading={t.overviewPlacesHeading}
          emptyText={t.overviewNoPlacesYet}
          rows={stats.places
            .slice(0, MAX_PLACES)
            .map(({ place, count }) => ({ id: place, label: place, count }))}
          total={stats.total}
          showTooltips
          onOpen={(place) => setSlice({ kind: "place", place })}
        />
      </div>

      <DecadeTimeline
        decades={stats.decades}
        t={t}
        onOpen={(decade) => setSlice({ kind: "decade", decade })}
      />

      <OfflineGeoMap
        items={items}
        t={t}
        onSelectCluster={({ label, filePaths }) =>
          setSlice({ kind: "geo", label, filePaths: new Set(filePaths) })
        }
      />

      <DuplicateGroups
        groups={scans.duplicateGroups}
        language={language}
        t={t}
        onQuickLook={onQuickLook}
      />
    </div>
  );
}
