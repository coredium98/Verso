import { useMemo, useState } from "react";
import { useFolderMedia } from "../hooks/useFolderMediaStore";
import { usePhotoFiles, type RunCommand } from "../hooks/usePhotoFiles";
import { usePhotoEditOutcome } from "../hooks/usePhotoEditOutcome";
import { useFolderSummary } from "../hooks/useFolderSummary";
import { useFolderTodo } from "../hooks/useFolderTodo";
import { useKnownPeople } from "../hooks/useKnownPeople";
import { useTodoProgress } from "../hooks/useTodoProgress";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type {
  AlbumDTO,
  FolderRuleDTO,
  FolderSliceDTO,
  Lives,
  PhotoViewPayload,
  UILanguage,
} from "../types/domain";
import { errorMessage } from "../utils/errors";
import { partTitle, type FolderPart } from "../utils/folderSlice";
import { isLocalPhoto } from "../utils/photoFields";
import { ActionBar, type BarAction } from "./ActionBar";
import type { FinderViewMode } from "./FinderViewSwitcher";
import { OfflineGeoMap } from "./OfflineGeoMap";
import { BarList } from "./overview/BarList";
import { DecadeTimeline } from "./overview/DecadeTimeline";
import { DuplicateGroups } from "./overview/DuplicateGroups";
import { FolderTodo } from "./overview/FolderTodo";
import { PeoplePortraits } from "./overview/PeoplePortraits";
import { SouvenirBook } from "./overview/SouvenirBook";
import { StatCards } from "./overview/StatCards";
import { VersoStudio } from "./VersoStudio";
import { useScopedState } from "../hooks/useScopedState";
import { useShownPhotos } from "../hooks/useShownPhotos";

const MAX_PLACES = 12;

/** Every photo of the part that is open, in the order of the files. */
const NO_SEARCH = {
  search: { text: "", tokens: [], filter: "all" },
  sort: "name",
  isDescending: false,
  groupsFolders: false,
} as const satisfies Partial<PhotoViewPayload>;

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
  const [part, setPart] = useScopedState<FolderPart | null>(scope, null);
  const open = (slice: FolderSliceDTO) => setPart({ slice });
  const progress = useTodoProgress(scope);
  const [ownViewMode, setOwnViewMode] = useState<FinderViewMode>("icons");
  const [isMakingBook, setIsMakingBook] = useState(false);

  const { items, loading, streamingMetadata, reload, applyUpdatedItemsInPlace } = useFolderMedia(
    rule.id,
    selectedSubfolderPath,
    onError,
  );
  const { showEditOutcome } = usePhotoEditOutcome({
    t,
    applyUpdatedItemsInPlace,
    reload,
    onStatusNotice,
    onError,
  });
  const files = usePhotoFiles({ rule, t, runCommand, onStatusNotice });
  const folder = { ruleID: rule.id, relativeSubfolderPath: selectedSubfolderPath };
  const summary = useFolderSummary(folder, items, onError);
  const knownPeople = useKnownPeople(items);
  const found = useFolderTodo({
    ...folder,
    items,
    streamingMetadata,
    lives,
    progress,
    onError,
  });
  const byPath = useMemo(() => new Map(items.map((item) => [item.filePath, item])), [items]);
  const { visibleItems: partItems } = useShownPhotos(
    items,
    part && { ...folder, ...part, ...NO_SEARCH },
    (error) => onError(errorMessage(error)),
    useMemo(() => [items, lives], [items, lives]),
  );
  const years = summary.years.map(({ year }) => year);
  const dateRange = Array.from(new Set([years.at(0), years.at(-1)]))
    .filter((year) => year !== undefined)
    .join(" - ");

  const scopeTitle = selectedSubfolderPath
    ? `${rule.folderName} / ${selectedSubfolderPath}`
    : rule.folderName;

  if (loading && items.length === 0) {
    return <div className="studio-empty">{t.loadingLabel}</div>;
  }

  const bookPhotos = (part ? partItems : items).filter(isLocalPhoto);
  const actions: BarAction[] = [{ id: "photos", label: t.tabVersoStudio, onSelect: onOpenStudio }];
  if (bookPhotos.length > 0) {
    actions.unshift({
      id: "book",
      label: t.exportBookButton,
      icon: "square.and.arrow.up",
      onSelect: () => setIsMakingBook(true),
    });
  }
  const book = (title: string, subtitle: string) =>
    isMakingBook && (
      <SouvenirBook
        photos={bookPhotos}
        title={title}
        subtitle={subtitle}
        language={language}
        t={t}
        onStatusNotice={onStatusNotice}
        onError={onError}
        onClose={() => setIsMakingBook(false)}
      />
    );

  if (part) {
    const title = partTitle(part, t);
    return (
      <div className="overview-container overview-drilldown-shell">
        <div className="overview-drilldown-bar">
          <button
            type="button"
            className="btn btn-secondary"
            aria-label={t.overviewBackToSummary}
            title={t.overviewBackToSummary}
            onClick={() => setPart(null)}
          >
            ← <span className="back-words">{t.overviewBackToSummary}</span>
          </button>
          <div className="overview-drilldown-title">
            <strong>{title}</strong>
            <span className="meta-muted">
              {" "}
              · {fill(t.photoCountLabel, { count: partItems.length })}
            </span>
          </div>
          <ActionBar actions={actions} t={t} />
          {book(title, scopeTitle)}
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
            part={part}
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
            {dateRange ? `${dateRange} · ` : ""}
            {fill(t.photoCountLabel, { count: items.length })}
            {streamingMetadata ? ` · ${t.readingPhotosLabel}` : ""}
          </span>
        </div>
        <ActionBar actions={actions} t={t} />
        {book(scopeTitle, dateRange)}
      </div>

      <StatCards
        summary={summary}
        streamingMetadata={streamingMetadata}
        t={t}
        onOpen={(gap) => open({ kind: "gap", gap })}
      />

      <FolderTodo
        folder={folder}
        photos={byPath}
        found={found}
        lives={lives}
        knownPeople={knownPeople}
        progress={progress}
        language={language}
        t={t}
        runCommand={runCommand}
        onQuickLook={onQuickLook}
        onShowImpossibleDates={() => open({ kind: "gap", gap: "impossibleDate" })}
        onEdited={(result, notice) => void showEditOutcome(result, notice)}
        onReloadNeeded={() => reload(true)}
        onStatusNotice={onStatusNotice}
        onError={onError}
      />

      <h3 className="overview-group-title">{t.overviewExplore}</h3>

      <PeoplePortraits
        people={summary.people}
        photos={byPath}
        found={found}
        t={t}
        onOpen={(name) => open({ kind: "person", name })}
      />

      <div className="overview-two-col">
        <BarList
          icon="calendar"
          heading={t.overviewDatesHeading}
          emptyText={t.overviewNoDatesYet}
          rows={summary.years.map(({ year, photoCount }) => ({
            id: year,
            label: String(year),
            count: photoCount,
          }))}
          total={summary.photoCount}
          onOpen={(year) => open({ kind: "year", year })}
        />
        <BarList
          icon="mappin.and.ellipse"
          heading={t.overviewPlacesHeading}
          emptyText={t.overviewNoPlacesYet}
          rows={summary.places
            .slice(0, MAX_PLACES)
            .map(({ place, photoCount }) => ({ id: place, label: place, count: photoCount }))}
          total={summary.photoCount}
          showTooltips
          onOpen={(place) => open({ kind: "place", place })}
        />
      </div>

      <DecadeTimeline
        decades={summary.decades}
        t={t}
        onOpen={(decade) => open({ kind: "decade", decade })}
      />

      <OfflineGeoMap
        pins={summary.map}
        t={t}
        onOpen={(label, among) => setPart({ label, among })}
      />

      <DuplicateGroups
        groups={found.todo?.duplicateGroups ?? []}
        language={language}
        t={t}
        onQuickLook={onQuickLook}
        onMerge={files.merge}
        onDismiss={(keys) =>
          void found.dismiss(keys).catch((e: unknown) => onError(errorMessage(e)))
        }
      />
    </div>
  );
}
