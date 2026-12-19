import { useCallback, useEffect, useMemo, useState } from "react";
import { versoBridge } from "../bridge/client";
import { useFolderMedia } from "../hooks/useFolderMediaStore";
import type { TranslationCatalog } from "../i18n/types";
import type {
  DuplicateScanGroupDTO,
  FolderRuleDTO,
  MediaMetadataDTO,
  PhotoScanInsightDTO,
  SouvenirBookLayout,
  SouvenirBookTheme,
  UILanguage,
} from "../types/domain";
import { buildThumbUrl } from "../utils/thumbUrl";
import { AIReviewQueue } from "./AIReviewQueue";
import { ExportBookDialog } from "./ExportBookDialog";
import type { FinderViewMode } from "./FinderViewSwitcher";
import { OfflineGeoMap } from "./OfflineGeoMap";
import { PeopleClusterBanner } from "./PeopleClusterBanner";
import { SfIcon } from "./SfIcons";
import { VersoStudio } from "./VersoStudio";

interface FolderOverviewProps {
  rule: FolderRuleDTO;
  selectedSubfolderPath: string | null;
  onSelectSubfolderPath?: (path: string | null) => void;
  viewMode?: FinderViewMode;
  onChangeViewMode?: (mode: FinderViewMode) => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  language: UILanguage;
  t: TranslationCatalog;
  onQuickLook: (filePath: string) => void;
  onOpenStudio: () => void;
  onStatusNotice: (message: string) => void;
  onError: (message: string) => void;
}

type DrilldownFilter =
  | { kind: "person"; name: string }
  | { kind: "year"; year: string }
  | { kind: "decade"; decade: number }
  | { kind: "place"; place: string }
  | { kind: "geo"; label: string; filePaths: Set<string> };

interface PersonAggregate {
  key: string;
  name: string;
  count: number;
  avatarThumbUrl: string;
}

function extractYear(rawDate: string | null | undefined): string | null {
  if (!rawDate) return null;
  const match = rawDate.match(/^(\d{4})/);
  return match ? match[1] : null;
}

function extractPlaceLabel(item: MediaMetadataDTO): string | null {
  if (item.sublocation && item.city) return `${item.sublocation}, ${item.city}`;
  if (item.sublocation) return item.sublocation;
  if (item.city && item.country) return `${item.city}, ${item.country}`;
  if (item.city) return item.city;
  if (item.country) return item.country;
  return null;
}

function extractPeopleNames(item: MediaMetadataDTO): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const f of item.faceRegions ?? []) {
    const clean = f.name.trim();
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      names.push(clean);
    }
  }
  for (const p of item.people ?? []) {
    const clean = p.trim();
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      names.push(clean);
    }
  }
  return names;
}

export function FolderOverview({
  rule,
  selectedSubfolderPath,
  onSelectSubfolderPath,
  viewMode,
  onChangeViewMode,
  searchInputRef,
  language,
  t,
  onQuickLook,
  onOpenStudio,
  onStatusNotice,
  onError,
}: FolderOverviewProps) {
  const { items, loading, streamingMetadata, reload, applyUpdatedItemsInPlace } = useFolderMedia(
    rule.id,
    selectedSubfolderPath,
    onError,
  );
  const [drilldown, setDrilldown] = useState<DrilldownFilter | null>(null);
  const [localViewMode, setLocalViewMode] = useState<FinderViewMode>("icons");
  const [approving, setApproving] = useState(false);
  const [canUndoMetadata, setCanUndoMetadata] = useState(false);
  const [duplicateGroups, setDuplicateGroups] = useState<DuplicateScanGroupDTO[]>([]);
  const [scanInsights, setScanInsights] = useState<Record<string, PhotoScanInsightDTO>>({});
  const [bookDialogOpen, setBookDialogOpen] = useState(false);
  const [exportingBook, setExportingBook] = useState(false);

  const effectiveViewMode = viewMode ?? localViewMode;
  const handleChangeViewMode = onChangeViewMode ?? setLocalViewMode;
  const handleSelectSubfolder = onSelectSubfolderPath ?? (() => {});

  useEffect(() => {
    setDrilldown(null);
    setDuplicateGroups([]);
    setScanInsights({});
  }, [rule.id, selectedSubfolderPath]);

  useEffect(() => {
    const hasLocalPhotos = items.some((i) => i.mediaKind === "photo" && !i.isCloudEvicted);
    if (!hasLocalPhotos || streamingMetadata) return;
    let cancelled = false;
    void versoBridge
      .invoke("analyzeFolderScans", {
        ruleID: rule.id,
        relativeSubfolderPath: selectedSubfolderPath,
        forceIndex: false,
      })
      .then((res) => {
        if (!cancelled) {
          setDuplicateGroups(res.duplicateGroups);
          setScanInsights(res.insights);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [items, rule.id, selectedSubfolderPath, streamingMetadata]);

  // Compute dynamic stats adapted to the active parent or subfolder scope
  const stats = useMemo(() => {
    const total = items.length;
    let datedCount = 0;
    let locatedCount = 0;
    let withPeopleCount = 0;
    let namedFaceRegionsCount = 0;

    const yearCounts = new Map<string, number>();
    const placeCounts = new Map<string, number>();
    const peopleMap = new Map<string, PersonAggregate>();

    for (const item of items) {
      const yr = extractYear(item.captureDateRaw);
      if (yr) {
        datedCount += 1;
        yearCounts.set(yr, (yearCounts.get(yr) ?? 0) + 1);
      }

      const place = extractPlaceLabel(item);
      if (place || item.gps) {
        locatedCount += 1;
        if (place) {
          placeCounts.set(place, (placeCounts.get(place) ?? 0) + 1);
        }
      }

      const names = extractPeopleNames(item);
      if (names.length > 0) {
        withPeopleCount += 1;
      }

      for (const f of item.faceRegions ?? []) {
        if (f.name.trim()) namedFaceRegionsCount += 1;
      }

      for (const name of names) {
        const key = name.toLowerCase();
        const matchingFace = (item.faceRegions ?? []).find(
          (f) => f.name.trim().toLowerCase() === key,
        );
        const croppedUrl = matchingFace
          ? buildThumbUrl(item.filePath, 96, {
              mtime: item.modifiedAtUnixMs,
              crop: `${matchingFace.x.toFixed(4)},${matchingFace.y.toFixed(4)},${matchingFace.width.toFixed(4)},${matchingFace.height.toFixed(4)}`,
            })
          : buildThumbUrl(item.filePath, 110, { mtime: item.modifiedAtUnixMs });

        const existing = peopleMap.get(key);
        if (!existing) {
          peopleMap.set(key, {
            key,
            name,
            count: 1,
            avatarThumbUrl: croppedUrl,
          });
        } else {
          existing.count += 1;
          // Upgrade to a cropped face avatar if the first photo only had a keyword tag
          if (matchingFace && !existing.avatarThumbUrl.includes("&crop=")) {
            existing.avatarThumbUrl = croppedUrl;
          }
        }
      }
    }

    const years = Array.from(yearCounts.entries())
      .map(([year, count]) => ({ year, count }))
      .sort((a, b) => a.year.localeCompare(b.year));

    const decadeCounts = new Map<number, number>();
    for (const row of years) {
      const yNum = Number(row.year);
      if (Number.isFinite(yNum)) {
        const decade = Math.floor(yNum / 10) * 10;
        decadeCounts.set(decade, (decadeCounts.get(decade) ?? 0) + row.count);
      }
    }
    const decades = Array.from(decadeCounts.entries())
      .map(([decade, count]) => ({ decade, count }))
      .sort((a, b) => a.decade - b.decade);

    const places = Array.from(placeCounts.entries())
      .map(([place, count]) => ({ place, count }))
      .sort((a, b) => b.count - a.count || a.place.localeCompare(b.place));

    const people = Array.from(peopleMap.values()).sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    );

    const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

    return {
      total,
      datedCount,
      datedPct: pct(datedCount),
      locatedCount,
      locatedPct: pct(locatedCount),
      withPeopleCount,
      withPeoplePct: pct(withPeopleCount),
      namedFaceRegionsCount,
      years,
      decades,
      places,
      people,
      dateRange:
        years.length > 1
          ? `${years[0].year} - ${years[years.length - 1].year}`
          : years.length === 1
            ? years[0].year
            : null,
    };
  }, [items]);

  const drilldownPredicate = useCallback(
    (item: MediaMetadataDTO): boolean => {
      if (!drilldown) return true;
      switch (drilldown.kind) {
        case "person": {
          const target = drilldown.name.toLowerCase();
          return extractPeopleNames(item).some((n) => n.toLowerCase() === target);
        }
        case "year":
          return extractYear(item.captureDateRaw) === drilldown.year;
        case "decade": {
          const y = Number(extractYear(item.captureDateRaw));
          return Number.isFinite(y) && Math.floor(y / 10) * 10 === drilldown.decade;
        }
        case "place":
          return extractPlaceLabel(item) === drilldown.place;
        case "geo":
          return drilldown.filePaths.has(item.filePath);
      }
    },
    [drilldown],
  );

  const drilldownItems = useMemo(() => {
    if (!drilldown) return [];
    return items.filter(drilldownPredicate);
  }, [drilldown, drilldownPredicate, items]);

  const activeBookItems = useMemo(() => {
    const base = drilldown ? drilldownItems : items;
    return base.filter((i) => i.mediaKind === "photo" && !i.isCloudEvicted);
  }, [drilldown, drilldownItems, items]);

  const handleExportSouvenirBook = async (options: {
    title: string;
    subtitle: string;
    layout: SouvenirBookLayout;
    theme: SouvenirBookTheme;
    sortChronologically: boolean;
  }) => {
    if (activeBookItems.length === 0) return;
    setExportingBook(true);
    try {
      const res = await versoBridge.invoke("exportSouvenirBookPdf", {
        filePaths: activeBookItems.map((i) => i.filePath),
        title: options.title,
        subtitle: options.subtitle.trim() || null,
        layout: options.layout,
        theme: options.theme,
        language,
        sortChronologically: options.sortChronologically,
      });
      setBookDialogOpen(false);
      if (!res.cancelled && res.outputPath) {
        onStatusNotice(
          language === "en"
            ? `Created PDF album (${res.pageCount} pages, ${res.photoCount} photos).`
            : `Album PDF créé (${res.pageCount} pages, ${res.photoCount} photos).`,
        );
      }
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingBook(false);
    }
  };

  const handleUndoMetadata = async () => {
    setApproving(true);
    try {
      const res = await versoBridge.invoke("undoMetadataBatch");
      setCanUndoMetadata(res.canUndoMetadata);
      if (res.updatedCount > 0) {
        onStatusNotice(
          language === "en"
            ? `Reverted face approvals on ${res.updatedCount} photo(s).`
            : `Approbations annulées sur ${res.updatedCount} photo(s).`,
        );
      }
      if (res.updatedItems && res.updatedItems.length > 0) {
        applyUpdatedItemsInPlace(res.updatedItems);
      } else {
        await reload(true);
      }
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setApproving(false);
    }
  };

  const scopeTitle = selectedSubfolderPath
    ? `${rule.folderName} / ${selectedSubfolderPath}`
    : rule.folderName;

  if (loading && items.length === 0) {
    return <div className="studio-empty">{language === "en" ? "Loading…" : "Chargement…"}</div>;
  }

  // Drilldown Gallery View (all photos of a clicked Person, Year, Decade, or Place)
  if (drilldown) {
    const heading =
      drilldown.kind === "person"
        ? drilldown.name
        : drilldown.kind === "year"
          ? drilldown.year
          : drilldown.kind === "decade"
            ? `${drilldown.decade}s`
            : drilldown.kind === "geo"
              ? drilldown.label
              : drilldown.place;

    return (
      <div className="overview-container overview-drilldown-shell">
        <div className="overview-drilldown-bar">
          <button type="button" className="btn btn-secondary" onClick={() => setDrilldown(null)}>
            {t.overviewBackToSummary}
          </button>
          <div className="overview-drilldown-title">
            <strong>{heading}</strong>
            <span className="meta-muted"> · {drilldownItems.length} photo(s)</span>
          </div>
          <div className="pane-actions">
            {activeBookItems.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary"
                data-testid="overview-export-book-btn"
                onClick={() => setBookDialogOpen(true)}
              >
                <SfIcon name="square.and.arrow.up" size={14} />
                <span>{t.exportBookButton}</span>
              </button>
            )}
            <button type="button" className="btn btn-quiet" onClick={onOpenStudio}>
              {t.tabVersoStudio}
            </button>
          </div>
        </div>

        <div className="overview-drilldown-workspace" data-testid="overview-drilldown-studio">
          <VersoStudio
            rule={rule}
            selectedSubfolderPath={selectedSubfolderPath}
            onSelectSubfolderPath={handleSelectSubfolder}
            viewMode={effectiveViewMode}
            onChangeViewMode={handleChangeViewMode}
            searchInputRef={searchInputRef}
            subsetFilter={drilldownPredicate}
            hidePeopleBanner={true}
            compactDrilldownMode={true}
            language={language}
            t={t}
            onQuickLook={onQuickLook}
            onStatusNotice={onStatusNotice}
            onError={onError}
          />
        </div>
        {bookDialogOpen && (
          <ExportBookDialog
            defaultTitle={heading}
            defaultSubtitle={scopeTitle}
            photoCount={activeBookItems.length}
            exporting={exportingBook}
            t={t}
            onConfirm={(opts) => void handleExportSouvenirBook(opts)}
            onClose={() => setBookDialogOpen(false)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="overview-container">
      {/* Scope header */}
      <div className="overview-scope-header">
        <div>
          <h2 className="overview-scope-title">{scopeTitle}</h2>
          <span className="form-row-hint">
            {stats.dateRange ? `${stats.dateRange} · ` : ""}
            {stats.total} photo(s)
            {streamingMetadata ? (language === "en" ? " · Reading EXIF…" : " · Lecture EXIF…") : ""}
          </span>
        </div>
        <div className="pane-actions">
          {canUndoMetadata && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={approving}
              onClick={() => void handleUndoMetadata()}
            >
              ↩ {t.studioUndoMetadataButton}
            </button>
          )}
          {activeBookItems.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="overview-export-book-btn"
              onClick={() => setBookDialogOpen(true)}
            >
              <SfIcon name="square.and.arrow.up" size={14} />
              <span>{t.exportBookButton}</span>
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={onOpenStudio}>
            {t.tabVersoStudio}
          </button>
        </div>
      </div>

      {/* 1. KPI Stat Cards */}
      <div className="overview-kpi-grid">
        <div className="grouped-tray overview-kpi-card">
          <span className="overview-kpi-label">{t.overviewPhotosTotal}</span>
          <strong className="overview-kpi-value">{stats.total}</strong>
          <span className="form-row-hint">{stats.dateRange ?? t.studioNoDateBadge}</span>
        </div>

        <div className="grouped-tray overview-kpi-card">
          <span className="overview-kpi-label">{t.overviewDatedLabel}</span>
          <strong className="overview-kpi-value">{stats.datedPct}%</strong>
          <div className="overview-progress">
            <div className="overview-progress-fill" style={{ width: `${stats.datedPct}%` }} />
          </div>
          <span className="form-row-hint">
            {stats.datedCount}/{stats.total}
          </span>
        </div>

        <div className="grouped-tray overview-kpi-card">
          <span className="overview-kpi-label">{t.overviewLocatedLabel}</span>
          <strong className="overview-kpi-value">{stats.locatedPct}%</strong>
          <div className="overview-progress">
            <div className="overview-progress-fill" style={{ width: `${stats.locatedPct}%` }} />
          </div>
          <span className="form-row-hint">
            {stats.locatedCount}/{stats.total}
          </span>
        </div>

        <div className="grouped-tray overview-kpi-card">
          <span className="overview-kpi-label">{t.overviewPeopleLabel}</span>
          <strong className="overview-kpi-value">{stats.withPeoplePct}%</strong>
          <div className="overview-progress">
            <div className="overview-progress-fill" style={{ width: `${stats.withPeoplePct}%` }} />
          </div>
          <span className="form-row-hint">
            {stats.withPeopleCount}/{stats.total}
          </span>
        </div>
      </div>

      {/* 1.5 Global On-Device AI Triage & Hygiene Hub */}
      <AIReviewQueue
        ruleID={rule.id}
        relativeSubfolderPath={selectedSubfolderPath}
        items={items}
        scanInsights={scanInsights}
        streamingMetadata={streamingMetadata}
        language={language}
        t={t}
        onQuickLook={onQuickLook}
        onBatchApplied={(res, msg) => {
          if (res.canUndoMetadata) setCanUndoMetadata(true);
          onStatusNotice(msg);
          if (res.updatedItems && res.updatedItems.length > 0) {
            applyUpdatedItemsInPlace(res.updatedItems);
          } else {
            void reload(true);
          }
        }}
        onReloadNeeded={() => reload(true)}
        onInsightsMutated={(updater) => setScanInsights(updater)}
        onError={onError}
      />

      {/* 2. People (Apple Photos style circular portraits) */}
      <section className="grouped-tray overview-section">
        <div className="overview-section-header">
          <h3 className="studio-card-title overview-heading-with-icon">
            <SfIcon name="person.crop.circle" size={16} />
            <span>
              {t.overviewPeopleHeading} ({stats.people.length})
            </span>
          </h3>
        </div>

        {stats.people.length === 0 ? (
          <p className="form-row-hint">{t.overviewNoPeopleYet}</p>
        ) : (
          <div className="overview-people-grid">
            {stats.people.map((person) => (
              <button
                key={person.key}
                type="button"
                className="overview-person-card"
                onClick={() => setDrilldown({ kind: "person", name: person.name })}
              >
                <div className="overview-person-avatar-wrap">
                  <img
                    src={person.avatarThumbUrl}
                    alt={person.name}
                    loading="lazy"
                    className="overview-person-avatar"
                  />
                </div>
                <span className="overview-person-name" title={person.name}>
                  {person.name}
                </span>
                <span className="overview-person-count">{person.count}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* 3. On-Device Face Clustering & Active Person Suggestions */}
      <PeopleClusterBanner
        ruleID={rule.id}
        relativeSubfolderPath={selectedSubfolderPath}
        items={items}
        streamingMetadata={streamingMetadata}
        knownPeopleNames={stats.people.map((p) => p.name)}
        language={language}
        t={t}
        variant="section"
        onQuickLook={onQuickLook}
        onBatchApplied={(res, msg) => {
          setCanUndoMetadata(res.canUndoMetadata);
          onStatusNotice(msg);
          if (res.updatedItems && res.updatedItems.length > 0) {
            applyUpdatedItemsInPlace(res.updatedItems);
          } else {
            void reload(true);
          }
        }}
        onError={onError}
      />

      {/* 4. Dates & Places Side-by-Side Breakdown */}
      <div className="overview-two-col">
        <section className="grouped-tray overview-section">
          <h3 className="studio-card-title overview-heading-with-icon">
            <SfIcon name="calendar" size={16} />
            <span>{t.overviewDatesHeading}</span>
          </h3>
          {stats.years.length === 0 ? (
            <p className="form-row-hint">{t.overviewNoDatesYet}</p>
          ) : (
            <div className="overview-bar-list">
              {stats.years.map((row) => {
                const widthPct = Math.max(8, Math.round((row.count / stats.total) * 100));
                return (
                  <button
                    key={row.year}
                    type="button"
                    className="overview-bar-row"
                    onClick={() => setDrilldown({ kind: "year", year: row.year })}
                  >
                    <span className="overview-bar-label">{row.year}</span>
                    <div className="overview-bar-track">
                      <div className="overview-bar-fill" style={{ width: `${widthPct}%` }} />
                    </div>
                    <span className="overview-bar-count">{row.count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="grouped-tray overview-section">
          <h3 className="studio-card-title overview-heading-with-icon">
            <SfIcon name="mappin.and.ellipse" size={16} />
            <span>{t.overviewPlacesHeading}</span>
          </h3>
          {stats.places.length === 0 ? (
            <p className="form-row-hint">{t.overviewNoPlacesYet}</p>
          ) : (
            <div className="overview-bar-list">
              {stats.places.slice(0, 12).map((row) => {
                const widthPct = Math.max(8, Math.round((row.count / stats.total) * 100));
                return (
                  <button
                    key={row.place}
                    type="button"
                    className="overview-bar-row"
                    onClick={() => setDrilldown({ kind: "place", place: row.place })}
                  >
                    <span className="overview-bar-label" title={row.place}>
                      {row.place}
                    </span>
                    <div className="overview-bar-track">
                      <div className="overview-bar-fill" style={{ width: `${widthPct}%` }} />
                    </div>
                    <span className="overview-bar-count">{row.count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 4.5 Interactive Decade Timeline & Offline Memory Map */}
      {stats.decades.length > 0 && (
        <section className="grouped-tray overview-section" data-testid="overview-decade-timeline">
          <h3 className="studio-card-title overview-heading-with-icon">
            <SfIcon name="calendar" size={16} />
            <span>{t.overviewDecadesHeading}</span>
          </h3>
          <div className="overview-decade-strip">
            {stats.decades.map((d) => {
              const heightPct = Math.max(
                18,
                Math.round((d.count / Math.max(...stats.decades.map((x) => x.count))) * 100),
              );
              return (
                <button
                  key={d.decade}
                  type="button"
                  className="overview-decade-col"
                  data-testid={`decade-pill-${d.decade}`}
                  onClick={() => setDrilldown({ kind: "decade", decade: d.decade })}
                >
                  <span className="overview-decade-count">{d.count}</span>
                  <div className="overview-decade-bar-wrap">
                    <div className="overview-decade-bar" style={{ height: `${heightPct}%` }} />
                  </div>
                  <span className="overview-decade-label">{d.decade}s</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <OfflineGeoMap
        items={items}
        t={t}
        onSelectCluster={(cluster) =>
          setDrilldown({
            kind: "geo",
            label: cluster.label,
            filePaths: new Set(cluster.filePaths),
          })
        }
      />

      {/* 5. Visual Duplicate Scan Hygiene */}
      {duplicateGroups.length > 0 && (
        <section className="grouped-tray overview-section">
          <h3 className="studio-card-title overview-heading-with-icon">
            <SfIcon name="sparkles" size={16} />
            <span>
              {t.overviewDuplicatesHeading} ({duplicateGroups.length})
            </span>
          </h3>
          <div className="overview-dup-groups">
            {duplicateGroups.slice(0, 20).map((group) => (
              <div key={group.groupID} className="overview-dup-group">
                {group.members.map((m) => {
                  const thumbUrl = buildThumbUrl(m.filePath, 120, { mtime: m.modifiedAtUnixMs });
                  const mb = (m.fileSizeBytes / (1024 * 1024)).toFixed(1);
                  return (
                    <div key={m.filePath} className="overview-dup-card">
                      <button
                        type="button"
                        className="overview-dup-thumb-btn"
                        onClick={() => onQuickLook(m.filePath)}
                      >
                        <img
                          src={thumbUrl}
                          alt={m.filename}
                          loading="lazy"
                          decoding="async"
                          className="overview-dup-thumb"
                        />
                      </button>
                      <div className="overview-dup-info">
                        <div className="overview-dup-name-row">
                          <strong className="overview-dup-name" title={m.filename}>
                            {m.filename}
                          </strong>
                          {m.isRecommendedMaster && (
                            <span className="people-cluster-privacy-pill">
                              {t.overviewDuplicateMasterBadge}
                            </span>
                          )}
                        </div>
                        <span className="form-row-hint">
                          {m.pixelWidth && m.pixelHeight
                            ? `${m.pixelWidth} × ${m.pixelHeight} px · `
                            : ""}
                          {mb} MB
                          {typeof m.sharpnessScore === "number"
                            ? ` · ${t.overviewDuplicateSharpnessLabel} ${Math.round(m.sharpnessScore)}/100`
                            : ""}
                          {m.relativeFolder ? ` · ${m.relativeFolder}` : ""}
                        </span>
                        <button
                          type="button"
                          className="btn btn-quiet studio-compact-btn"
                          onClick={() =>
                            void versoBridge.invoke("revealInFinder", { path: m.filePath })
                          }
                        >
                          {t.revealInFinder}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </section>
      )}
      {bookDialogOpen && (
        <ExportBookDialog
          defaultTitle={scopeTitle}
          defaultSubtitle={stats.dateRange ?? ""}
          photoCount={activeBookItems.length}
          exporting={exportingBook}
          t={t}
          onConfirm={(opts) => void handleExportSouvenirBook(opts)}
          onClose={() => setBookDialogOpen(false)}
        />
      )}
    </div>
  );
}
