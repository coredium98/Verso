import { useEffect, useMemo, useState } from "react";
import { versoBridge } from "../bridge/client";
import { useFolderMedia } from "../hooks/useFolderMediaStore";
import type { TranslationCatalog } from "../i18n/types";
import type {
  FaceSuggestionDTO,
  FolderRuleDTO,
  MediaMetadataDTO,
  UILanguage,
} from "../types/domain";
import { formatExistingExifDate } from "../utils/dateParser";
import { buildThumbUrl } from "../utils/thumbUrl";
import { SfIcon } from "./SfIcons";
import { VirtualizedPhotoGrid } from "./VirtualizedPhotoGrid";

interface FolderOverviewProps {
  rule: FolderRuleDTO;
  selectedSubfolderPath: string | null;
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
  | { kind: "place"; place: string };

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

  // Apple Vision batch face suggestions
  const [scanningSuggestions, setScanningSuggestions] = useState(false);
  const [hasScannedSuggestions, setHasScannedSuggestions] = useState(false);
  const [suggestions, setSuggestions] = useState<FaceSuggestionDTO[]>([]);
  const [checkedSuggestionIDs, setCheckedSuggestionIDs] = useState<Set<string>>(new Set());
  const [approving, setApproving] = useState(false);
  const [canUndoMetadata, setCanUndoMetadata] = useState(false);

  useEffect(() => {
    setDrilldown(null);
    setSuggestions([]);
    setCheckedSuggestionIDs(new Set());
    setHasScannedSuggestions(false);
  }, [rule.id, selectedSubfolderPath]);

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
      places,
      people,
      dateRange:
        years.length > 1
          ? `${years[0].year} – ${years[years.length - 1].year}`
          : years.length === 1
            ? years[0].year
            : null,
    };
  }, [items]);

  const drilldownItems = useMemo(() => {
    if (!drilldown) return [];
    switch (drilldown.kind) {
      case "person": {
        const target = drilldown.name.toLowerCase();
        return items.filter((item) =>
          extractPeopleNames(item).some((n) => n.toLowerCase() === target),
        );
      }
      case "year":
        return items.filter((item) => extractYear(item.captureDateRaw) === drilldown.year);
      case "place":
        return items.filter((item) => extractPlaceLabel(item) === drilldown.place);
    }
  }, [drilldown, items]);

  const groupedSuggestions = useMemo(() => {
    const groups = new Map<string, FaceSuggestionDTO[]>();
    for (const s of suggestions) {
      const list = groups.get(s.suggestedName) ?? [];
      list.push(s);
      groups.set(s.suggestedName, list);
    }
    return Array.from(groups.entries()).map(([name, list]) => ({ name, items: list }));
  }, [suggestions]);

  const handleScanSuggestions = async () => {
    setScanningSuggestions(true);
    setHasScannedSuggestions(true);
    try {
      const found = await versoBridge.invoke("suggestFaces", {
        ruleID: rule.id,
        relativeSubfolderPath: selectedSubfolderPath,
      });
      setSuggestions(found);
      setCheckedSuggestionIDs(new Set(found.map((s) => s.id)));
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setScanningSuggestions(false);
    }
  };

  const handleApproveSuggestions = async () => {
    const chosen = suggestions.filter((s) => checkedSuggestionIDs.has(s.id));
    if (chosen.length === 0) return;

    setApproving(true);
    try {
      const res = await versoBridge.invoke("approveFaceSuggestions", {
        approvals: chosen.map((s) => ({
          filePath: s.filePath,
          faceRegion: s.faceRegion,
        })),
      });
      setCanUndoMetadata(res.canUndoMetadata);
      onStatusNotice(
        language === "en"
          ? `Approved ${chosen.length} face suggestion(s) across ${res.updatedCount} photo(s).`
          : `${chosen.length} suggestion(s) de visage approuvée(s) sur ${res.updatedCount} photo(s).`,
      );
      setSuggestions((prev) => prev.filter((s) => !checkedSuggestionIDs.has(s.id)));
      setCheckedSuggestionIDs(new Set());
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

  // Drilldown Gallery View (all photos of a clicked Person, Year, or Place)
  if (drilldown) {
    const heading =
      drilldown.kind === "person"
        ? drilldown.name
        : drilldown.kind === "year"
          ? drilldown.year
          : drilldown.place;

    return (
      <div className="overview-container">
        <div className="overview-drilldown-bar">
          <button type="button" className="btn btn-secondary" onClick={() => setDrilldown(null)}>
            {t.overviewBackToSummary}
          </button>
          <div className="overview-drilldown-title">
            <strong>{heading}</strong>
            <span className="meta-muted"> · {drilldownItems.length} photo(s)</span>
          </div>
          <button type="button" className="btn btn-quiet" onClick={onOpenStudio}>
            {t.tabVersoStudio}
          </button>
        </div>

        <VirtualizedPhotoGrid
          sections={[
            {
              key: "__drilldown__",
              entries: drilldownItems.map((item, flatIndex) => ({ item, flatIndex })),
            },
          ]}
          renderTile={(item) => {
            const dateText = formatExistingExifDate(item.captureDateRaw, language);
            const placeText = extractPlaceLabel(item);
            const thumbUrl = buildThumbUrl(item.filePath, 180, { mtime: item.modifiedAtUnixMs });
            return (
              <button
                key={item.filePath}
                type="button"
                className="studio-tile"
                onDoubleClick={() => onQuickLook(item.filePath)}
                onClick={() => onQuickLook(item.filePath)}
              >
                <div className="studio-tile-thumb-wrap">
                  <img
                    src={thumbUrl}
                    alt={item.filename}
                    width={240}
                    height={180}
                    loading="lazy"
                    decoding="async"
                    className="studio-tile-thumb"
                  />
                  {item.isCloudEvicted && <span className="studio-cloud-badge">iCloud</span>}
                </div>
                <div className="studio-tile-meta">
                  <span className="studio-tile-name" title={item.filename}>
                    {item.filename}
                  </span>
                  <span className="studio-tile-sub">
                    {dateText ?? t.studioNoDateBadge}
                    {placeText ? ` · ${placeText}` : ""}
                  </span>
                </div>
              </button>
            );
          }}
        />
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

      {/* 3. Apple Vision Batch Face Suggestions */}
      <section className="grouped-tray overview-section">
        <div className="overview-section-header">
          <h3 className="studio-card-title overview-heading-with-icon">
            <SfIcon name="sparkles" size={16} />
            <span>{t.overviewSuggestionsHeading}</span>
          </h3>
          <div className="pane-actions">
            {checkedSuggestionIDs.size > 0 && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={approving}
                onClick={() => void handleApproveSuggestions()}
              >
                {t.overviewApproveSelected} ({checkedSuggestionIDs.size})
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              disabled={scanningSuggestions || stats.namedFaceRegionsCount === 0}
              onClick={() => void handleScanSuggestions()}
            >
              {scanningSuggestions
                ? t.overviewSuggestionsScanning
                : t.overviewSuggestionsScanButton}
            </button>
          </div>
        </div>

        {stats.namedFaceRegionsCount === 0 ? (
          <p className="form-row-hint">{t.overviewSuggestionsNeedNamed}</p>
        ) : hasScannedSuggestions && suggestions.length === 0 && !scanningSuggestions ? (
          <p className="form-row-hint">{t.overviewSuggestionsEmpty}</p>
        ) : groupedSuggestions.length > 0 ? (
          <div className="overview-suggestion-groups">
            {groupedSuggestions.map((group) => (
              <div key={group.name} className="overview-suggestion-group">
                <div className="overview-suggestion-group-header">
                  <strong>
                    {group.name} ({group.items.length})
                  </strong>
                </div>
                <div className="overview-suggestion-strip">
                  {group.items.map((s) => {
                    const checked = checkedSuggestionIDs.has(s.id);
                    const cropUrl = buildThumbUrl(s.filePath, 96, {
                      crop: `${s.faceRegion.x.toFixed(4)},${s.faceRegion.y.toFixed(4)},${s.faceRegion.width.toFixed(4)},${s.faceRegion.height.toFixed(4)}`,
                    });
                    return (
                      <label
                        key={s.id}
                        className={`overview-suggestion-tile ${checked ? "is-checked" : ""}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setCheckedSuggestionIDs((prev) => {
                              const next = new Set(prev);
                              if (next.has(s.id)) next.delete(s.id);
                              else next.add(s.id);
                              return next;
                            });
                          }}
                        />
                        <img
                          src={cropUrl}
                          alt={s.filename}
                          loading="lazy"
                          decoding="async"
                          className="overview-suggestion-face"
                        />
                        <span className="overview-suggestion-meta" title={s.filename}>
                          {s.confidence}%
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </section>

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
    </div>
  );
}
