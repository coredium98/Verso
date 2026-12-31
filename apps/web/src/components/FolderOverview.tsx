import { useCallback, useMemo, useState } from "react";
import { useFolderMedia } from "../hooks/useFolderMediaStore";
import type { RunCommand } from "../hooks/usePhotoFiles";
import { useBirthYears } from "../hooks/useBirthYears";
import { usePhotoEditOutcome } from "../hooks/usePhotoEditOutcome";
import { usePrintedDates } from "../hooks/usePrintedDates";
import { useSameEvents } from "../hooks/useSameEvents";
import { useScanInsights } from "../hooks/useScanInsights";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { AlbumDTO, Lives, FolderRuleDTO, MediaMetadataDTO, UILanguage } from "../types/domain";
import { computeFolderStats, isInSlice, sliceTitle, type FolderSlice } from "../utils/folderStats";
import { listTodo, todoLabel } from "../utils/todo";
import { BirthYears } from "./BirthYears";
import { AIReviewQueue } from "./AIReviewQueue";
import type { FinderViewMode } from "./FinderViewSwitcher";
import { OfflineGeoMap } from "./OfflineGeoMap";
import { BarList } from "./overview/BarList";
import { DecadeTimeline } from "./overview/DecadeTimeline";
import { DuplicateGroups } from "./overview/DuplicateGroups";
import { PeoplePortraits } from "./overview/PeoplePortraits";
import { SouvenirBookButton } from "./overview/SouvenirBookButton";
import { StatCards } from "./overview/StatCards";
import { PrintedDates } from "./PrintedDates";
import { SameEvents } from "./SameEvents";
import { PeopleClusterBanner } from "./PeopleClusterBanner";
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
  const [slice, setSlice] = useScopedState<FolderSlice | null>(
    `${rule.id}::${selectedSubfolderPath ?? ""}`,
    null,
  );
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
  const scans = useScanInsights({
    ruleID: rule.id,
    relativeSubfolderPath: selectedSubfolderPath,
    items,
    streamingMetadata,
  });
  const printedDates = usePrintedDates({
    ruleID: rule.id,
    relativeSubfolderPath: selectedSubfolderPath,
    items,
    streamingMetadata,
    dismissedKeys: scans.dismissedKeys,
  });
  const showPrintedAnswer = async () => {
    // In this order, a hidden date never comes back for a moment in the other suggestions.
    await scans.refresh();
    await printedDates.refresh();
  };
  const stats = useMemo(() => computeFolderStats(items), [items]);
  const todo = useMemo(() => listTodo(items, lives), [lives, items]);
  const knownPeople = useMemo(() => stats.people.map(({ name }) => name), [stats]);

  const births = useBirthYears({
    ruleID: rule.id,
    relativeSubfolderPath: selectedSubfolderPath,
    items,
    streamingMetadata,
    lives,
    peopleCount: stats.people.length,
    dismissedKeys: scans.dismissedKeys,
    dismiss: scans.dismiss,
  });

  const sameEvents = useSameEvents({
    ruleID: rule.id,
    relativeSubfolderPath: selectedSubfolderPath,
    items,
    streamingMetadata,
    dismissedKeys: scans.dismissedKeys,
    dismiss: scans.dismiss,
  });

  const isInOpenSlice = useCallback(
    (item: MediaMetadataDTO) => slice === null || isInSlice(item, slice, lives),
    [lives, slice],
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
              onClick={() => void undoMetadata()}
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

      <StatCards stats={stats} t={t} />

      {!streamingMetadata && (
        <BarList
          icon="list.bullet"
          heading={t.todoHeading}
          emptyText={t.todoNothing}
          rows={todo.map(({ id, count }) => ({ id, label: todoLabel(id, t), count }))}
          total={stats.total}
          onOpen={(id) => setSlice({ kind: "todo", id })}
        />
      )}

      <PrintedDates
        folders={printedDates.folders}
        language={language}
        t={t}
        runCommand={runCommand}
        onQuickLook={onQuickLook}
        onEdited={(result, notice) => void showEditOutcome(result, notice)}
        onAnswered={showPrintedAnswer}
        onDismiss={scans.dismiss}
        onError={onError}
      />

      <AIReviewQueue
        ruleID={rule.id}
        relativeSubfolderPath={selectedSubfolderPath}
        items={items}
        scanInsights={scans.insights}
        dismissedKeys={scans.dismissedKeys}
        eventPlacedPaths={sameEvents.placedPaths}
        printedDates={printedDates.policy}
        streamingMetadata={streamingMetadata}
        language={language}
        t={t}
        onQuickLook={onQuickLook}
        onBatchApplied={(result, notice) => void showEditOutcome(result, notice)}
        onReloadNeeded={() => reload(true)}
        onRotated={scans.forgetRotations}
        onDismiss={scans.dismiss}
        onError={onError}
      />

      <SameEvents
        found={sameEvents}
        language={language}
        t={t}
        runCommand={runCommand}
        onQuickLook={onQuickLook}
        onEdited={(result, notice) => void showEditOutcome(result, notice)}
        onStatusNotice={onStatusNotice}
        onError={onError}
      />

      <BirthYears
        found={births}
        t={t}
        runCommand={runCommand}
        onStatusNotice={onStatusNotice}
        onError={onError}
      />

      <PeoplePortraits
        people={stats.people}
        t={t}
        onOpen={(name) => setSlice({ kind: "person", name })}
      />

      <PeopleClusterBanner
        ruleID={rule.id}
        relativeSubfolderPath={selectedSubfolderPath}
        items={items}
        streamingMetadata={streamingMetadata}
        knownPeopleNames={knownPeople}
        t={t}
        variant="section"
        onQuickLook={onQuickLook}
        onBatchApplied={(result, notice) => void showEditOutcome(result, notice)}
        onError={onError}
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
