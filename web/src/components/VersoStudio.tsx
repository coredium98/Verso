import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { TranslationCatalog } from "../i18n";
import type {
  FolderRuleDTO,
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  UILanguage,
} from "../types/domain";
import {
  searchLocalPlaces,
  searchOpenStreetMapPlaces,
  type PlaceSuggestion,
} from "../utils/placeSearch";

type DatePrecision = "exact" | "monthYear" | "year" | "circa";

interface VersoStudioProps {
  rule: FolderRuleDTO;
  language: UILanguage;
  t: TranslationCatalog;
  onQuickLook: (filePath: string) => void;
  onStatusNotice: (message: string) => void;
  onError: (message: string) => void;
}

const MONTHS_FR = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
];

const MONTHS_EN = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatShortDateBadge(raw?: string | null): string | null {
  if (!raw) return null;
  const match = /^(\d{4})[:-](\d{2})[:-](\d{2})/.exec(raw);
  if (!match) return raw.slice(0, 10);
  const [, y, m, d] = match;
  if (m === "01" && d === "01") return y;
  return `${y}-${m}-${d}`;
}

export function VersoStudio({
  rule,
  language,
  t,
  onQuickLook,
  onStatusNotice,
  onError,
}: VersoStudioProps) {
  const [selectedSubfolder, setSelectedSubfolder] = useState<string>(() =>
    rule.targetMode === "subfolders" && rule.discoveredSubfolders.length > 0
      ? rule.discoveredSubfolders[0].relativePath
      : "",
  );
  const [items, setItems] = useState<MediaMetadataDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const lastClickedIndexRef = useRef<number | null>(null);

  // Date editor state
  const [datePrecision, setDatePrecision] = useState<DatePrecision>("year");
  const [exactDate, setExactDate] = useState("");
  const [yearInput, setYearInput] = useState("");
  const [monthInput, setMonthInput] = useState(6);

  // Hybrid single-bar location search state
  const [placeQuery, setPlaceQuery] = useState("");
  const [localResults, setLocalResults] = useState<PlaceSuggestion[]>([]);
  const [osmResults, setOsmResults] = useState<PlaceSuggestion[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<PlaceSuggestion | null>(null);
  const [sublocationInput, setSublocationInput] = useState("");

  // People & story state
  const [peopleInput, setPeopleInput] = useState("");
  const [captionInput, setCaptionInput] = useState("");

  const [applying, setApplying] = useState(false);
  const [canUndoMetadata, setCanUndoMetadata] = useState(false);

  const firstSubfolderPath = rule.discoveredSubfolders[0]?.relativePath ?? "";

  // Reset selected subfolder when switching parent rule
  useEffect(() => {
    const defaultSub = rule.targetMode === "subfolders" ? firstSubfolderPath : "";
    setSelectedSubfolder(defaultSub);
    setSelectedPaths(new Set());
    lastClickedIndexRef.current = null;
  }, [rule.id, rule.targetMode, firstSubfolderPath]);

  const loadMedia = useCallback(async () => {
    setLoading(true);
    try {
      const list = await versoBridge.invoke("listFolderMedia", {
        ruleID: rule.id,
        relativeSubfolderPath: selectedSubfolder || null,
      });
      setItems(list);
      setSelectedPaths((prev) => {
        const valid = new Set(list.map((i) => i.filePath));
        const kept = new Set<string>();
        for (const p of prev) {
          if (valid.has(p)) kept.add(p);
        }
        return kept;
      });
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [onError, rule.id, selectedSubfolder]);

  useEffect(() => {
    void loadMedia();
  }, [loadMedia]);

  // Hybrid place search: instant offline local database + debounced OpenStreetMap enrichment
  useEffect(() => {
    if (selectedPlace || placeQuery.trim().length < 2) {
      setLocalResults([]);
      setOsmResults([]);
      return;
    }

    setLocalResults(searchLocalPlaces(placeQuery, 5));

    if (placeQuery.trim().length < 3) {
      setOsmResults([]);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void searchOpenStreetMapPlaces(placeQuery, language, controller.signal)
        .then((remote) => {
          setOsmResults(remote);
        })
        .catch(() => {
          // Offline or aborted: local results remain available with zero error noise
        });
    }, 400);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [language, placeQuery, selectedPlace]);

  const mergedSuggestions = useMemo(() => {
    const seen = new Set(
      localResults.map((r) => `${r.city.toLowerCase()}|${r.country.toLowerCase()}`),
    );
    const filteredOsm = osmResults.filter(
      (r) => !seen.has(`${r.city.toLowerCase()}|${r.country.toLowerCase()}`),
    );
    return [...localResults, ...filteredOsm].slice(0, 8);
  }, [localResults, osmResults]);

  const handleTileClick = (index: number, filePath: string, event: React.MouseEvent) => {
    if (event.shiftKey && lastClickedIndexRef.current !== null) {
      const start = Math.min(lastClickedIndexRef.current, index);
      const end = Math.max(lastClickedIndexRef.current, index);
      setSelectedPaths((prev) => {
        const next = new Set(prev);
        for (let i = start; i <= end; i += 1) {
          next.add(items[i].filePath);
        }
        return next;
      });
      return;
    }

    if (event.metaKey || event.ctrlKey) {
      setSelectedPaths((prev) => {
        const next = new Set(prev);
        if (next.has(filePath)) {
          next.delete(filePath);
        } else {
          next.add(filePath);
        }
        return next;
      });
      lastClickedIndexRef.current = index;
      return;
    }

    setSelectedPaths(new Set([filePath]));
    lastClickedIndexRef.current = index;
  };

  const buildPatch = (): MediaMetadataPatchDTO | null => {
    const patch: MediaMetadataPatchDTO = {};
    let hasAnyField = false;

    // 1. Date
    if (datePrecision === "exact" && /^\d{4}-\d{2}-\d{2}$/.test(exactDate)) {
      const [y, m, d] = exactDate.split("-");
      patch.exifDateString = `${y}:${m}:${d} 12:00:00`;
      patch.iptcDateString = `${y}${m}${d}`;
      hasAnyField = true;
    } else if (datePrecision === "monthYear" && /^\d{4}$/.test(yearInput.trim())) {
      const y = yearInput.trim();
      const m = pad2(monthInput);
      patch.exifDateString = `${y}:${m}:01 12:00:00`;
      patch.iptcDateString = `${y}${m}01`;
      hasAnyField = true;
    } else if (
      (datePrecision === "year" || datePrecision === "circa") &&
      /^\d{4}$/.test(yearInput.trim())
    ) {
      const y = yearInput.trim();
      patch.exifDateString = `${y}:01:01 12:00:00`;
      patch.iptcDateString = `${y}0101`;
      hasAnyField = true;
    }

    // 2. Location
    if (selectedPlace) {
      patch.gps = { latitude: selectedPlace.latitude, longitude: selectedPlace.longitude };
      patch.city = selectedPlace.city;
      patch.state = selectedPlace.state;
      patch.country = selectedPlace.country;
      hasAnyField = true;
    }
    if (sublocationInput.trim()) {
      patch.sublocation = sublocationInput.trim();
      hasAnyField = true;
    }

    // 3. People & Story
    if (peopleInput.trim()) {
      patch.people = peopleInput
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      hasAnyField = true;
    }

    const trimmedCaption = captionInput.trim();
    if (trimmedCaption) {
      patch.caption = trimmedCaption;
      hasAnyField = true;
    } else if (datePrecision === "circa" && /^\d{4}$/.test(yearInput.trim())) {
      patch.caption = language === "en" ? `Circa ${yearInput.trim()}` : `Vers ${yearInput.trim()}`;
    }

    return hasAnyField ? patch : null;
  };

  const handleApplyBatch = async () => {
    if (selectedPaths.size === 0) return;
    const patch = buildPatch();
    if (!patch) return;

    setApplying(true);
    try {
      const res = await versoBridge.invoke("applyMetadataBatch", {
        filePaths: Array.from(selectedPaths),
        patch,
      });
      setCanUndoMetadata(res.canUndoMetadata);
      if (res.updatedCount > 0) {
        onStatusNotice(
          language === "en"
            ? `Saved metadata to ${res.updatedCount} photo(s).`
            : `Métadonnées enregistrées sur ${res.updatedCount} photo(s).`,
        );
      }
      await loadMedia();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setApplying(false);
    }
  };

  const handleUndoMetadata = async () => {
    setApplying(true);
    try {
      const res = await versoBridge.invoke("undoMetadataBatch");
      setCanUndoMetadata(res.canUndoMetadata);
      if (res.updatedCount > 0) {
        onStatusNotice(
          language === "en"
            ? `Reverted metadata on ${res.updatedCount} photo(s).`
            : `Métadonnées restaurées sur ${res.updatedCount} photo(s).`,
        );
      }
      await loadMedia();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setApplying(false);
    }
  };

  const months = language === "en" ? MONTHS_EN : MONTHS_FR;
  const selectedCount = selectedPaths.size;
  const canApply = selectedCount > 0 && buildPatch() !== null && !applying;

  return (
    <div className="studio-layout">
      <div className="studio-grid-pane">
        <div className="studio-toolbar">
          <div className="studio-toolbar-left">
            <select
              aria-label={t.studioFolderLabel}
              className="select-field"
              value={selectedSubfolder}
              onChange={(e) => {
                setSelectedSubfolder(e.target.value);
                setSelectedPaths(new Set());
              }}
            >
              <option value="">{t.studioRootFolderOption}</option>
              {rule.discoveredSubfolders.map((sub) => (
                <option key={sub.relativePath} value={sub.relativePath}>
                  {sub.relativePath} ({sub.mediaFileCount})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              disabled={items.length === 0}
              onClick={() => setSelectedPaths(new Set(items.map((i) => i.filePath)))}
            >
              {t.studioSelectAll}
            </button>
            {selectedCount > 0 && (
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => setSelectedPaths(new Set())}
              >
                {t.studioDeselectAll}
              </button>
            )}
          </div>

          <div className="studio-toolbar-right">
            {canUndoMetadata && (
              <button
                type="button"
                className="btn"
                disabled={applying}
                onClick={() => void handleUndoMetadata()}
              >
                ↩ {t.studioUndoMetadataButton}
              </button>
            )}
            <span className="section-count">
              {selectedCount > 0 ? `${selectedCount} / ${items.length}` : items.length}
            </span>
          </div>
        </div>

        {loading ? (
          <p className="muted-note" style={{ padding: "12px 2px" }}>
            …
          </p>
        ) : items.length === 0 ? (
          <div className="grouped-tray" style={{ padding: "16px" }}>
            <p className="muted-note">{t.studioEmptyFolder}</p>
          </div>
        ) : (
          <div className="studio-grid">
            {items.map((item, idx) => {
              const isSelected = selectedPaths.has(item.filePath);
              const dateBadge = formatShortDateBadge(item.captureDateRaw);
              const placeBadge = item.city || item.country;
              return (
                <button
                  key={item.filePath}
                  type="button"
                  className={`studio-tile ${isSelected ? "is-selected" : ""}`}
                  onClick={(e) => handleTileClick(idx, item.filePath, e)}
                  onDoubleClick={() => onQuickLook(item.filePath)}
                >
                  <div className="studio-thumb-wrap">
                    {item.mediaKind === "photo" ? (
                      <img
                        src={`verso://thumb?path=${encodeURIComponent(item.filePath)}`}
                        alt={item.filename}
                        loading="lazy"
                        className="studio-thumb-img"
                      />
                    ) : (
                      <span className="studio-video-tag">{t.kindVideo}</span>
                    )}
                    {isSelected && <span className="studio-check-badge">✓</span>}
                  </div>
                  <div className="studio-tile-meta">
                    <span className="studio-tile-name" title={item.filename}>
                      {item.filename}
                    </span>
                    <span className="studio-tile-sub">
                      {dateBadge ?? t.studioNoDateBadge}
                      {placeBadge ? ` · ${placeBadge}` : ""}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <aside className="studio-editor-pane">
        {selectedCount === 0 ? (
          <div className="grouped-tray" style={{ padding: "16px" }}>
            <p className="muted-note">{t.studioNoSelection}</p>
          </div>
        ) : (
          <div className="studio-editor-stack">
            <div className="studio-selection-title">
              {selectedCount === 1
                ? items.find((i) => selectedPaths.has(i.filePath))?.filename
                : language === "en"
                  ? `${selectedCount} photos selected`
                  : `${selectedCount} photos sélectionnées`}
            </div>

            {/* 1. WHEN */}
            <div className="grouped-tray studio-card">
              <div className="studio-card-title">{t.studioWhenHeading}</div>
              <div className="segmented" style={{ width: "100%" }}>
                {(["exact", "monthYear", "year", "circa"] as DatePrecision[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    style={{ flex: 1, padding: "0 6px", fontSize: "11px" }}
                    className={`segment-btn ${datePrecision === mode ? "is-active" : ""}`}
                    onClick={() => setDatePrecision(mode)}
                  >
                    {mode === "exact"
                      ? t.studioDateExact
                      : mode === "monthYear"
                        ? t.studioDateMonthYear
                        : mode === "year"
                          ? t.studioDateYear
                          : t.studioDateCirca}
                  </button>
                ))}
              </div>

              {datePrecision === "exact" && (
                <input
                  type="date"
                  className="input-field"
                  min="1850-01-01"
                  max="2099-12-31"
                  value={exactDate}
                  onChange={(e) => setExactDate(e.target.value)}
                />
              )}

              {datePrecision === "monthYear" && (
                <div className="series-inline-controls">
                  <select
                    className="select-field"
                    style={{ flex: 1 }}
                    value={monthInput}
                    onChange={(e) => setMonthInput(Number(e.target.value))}
                  >
                    {months.map((m, i) => (
                      <option key={m} value={i + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    className="input-field is-mono"
                    style={{ width: "86px" }}
                    placeholder={t.studioYearPlaceholder}
                    value={yearInput}
                    onChange={(e) => setYearInput(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  />
                </div>
              )}

              {(datePrecision === "year" || datePrecision === "circa") && (
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  className="input-field is-mono"
                  placeholder={t.studioYearPlaceholder}
                  value={yearInput}
                  onChange={(e) => setYearInput(e.target.value.replace(/\D/g, "").slice(0, 4))}
                />
              )}

              <span className="form-row-hint">{t.studioScanPreservedNote}</span>
            </div>

            {/* 2. WHERE (Single hybrid Local + OpenStreetMap bar) */}
            <div className="grouped-tray studio-card">
              <div className="studio-card-title">{t.studioWhereHeading}</div>

              {selectedPlace ? (
                <div className="studio-selected-place">
                  <div className="studio-selected-place-copy">
                    <span className="studio-place-main">{selectedPlace.label}</span>
                    <span className="form-row-hint">
                      {selectedPlace.source === "local" ? t.studioSourceLocal : t.studioSourceOsm} ·{" "}
                      {selectedPlace.latitude.toFixed(4)}, {selectedPlace.longitude.toFixed(4)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-quiet"
                    onClick={() => {
                      setSelectedPlace(null);
                      setPlaceQuery("");
                    }}
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <div className="studio-place-search">
                  <input
                    type="search"
                    className="input-field"
                    style={{ width: "100%" }}
                    placeholder={t.studioPlacePlaceholder}
                    value={placeQuery}
                    onChange={(e) => setPlaceQuery(e.target.value)}
                  />
                  {mergedSuggestions.length > 0 && (
                    <div className="studio-place-dropdown">
                      {mergedSuggestions.map((place) => (
                        <button
                          key={place.id}
                          type="button"
                          className="studio-place-option"
                          onClick={() => {
                            setSelectedPlace(place);
                            setPlaceQuery(place.label);
                            setLocalResults([]);
                            setOsmResults([]);
                          }}
                        >
                          <span className="studio-place-option-label">{place.label}</span>
                          <span className="studio-place-source">
                            {place.source === "local" ? t.studioSourceLocal : t.studioSourceOsm}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <input
                type="text"
                className="input-field"
                placeholder={t.studioSublocationPlaceholder}
                value={sublocationInput}
                onChange={(e) => setSublocationInput(e.target.value)}
              />
            </div>

            {/* 3. WHO & STORY */}
            <div className="grouped-tray studio-card">
              <div className="studio-card-title">{t.studioWhoWhatHeading}</div>
              <input
                type="text"
                className="input-field"
                placeholder={t.studioPeoplePlaceholder}
                value={peopleInput}
                onChange={(e) => setPeopleInput(e.target.value)}
              />
              <textarea
                className="studio-textarea"
                rows={3}
                placeholder={t.studioCaptionPlaceholder}
                value={captionInput}
                onChange={(e) => setCaptionInput(e.target.value)}
              />
            </div>

            <button
              type="button"
              className="btn btn-primary"
              style={{ height: "34px", fontSize: "13px" }}
              disabled={!canApply}
              onClick={() => void handleApplyBatch()}
            >
              {t.studioApplyButton} ({selectedCount})
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
