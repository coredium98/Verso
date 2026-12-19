import { useEffect, useMemo, useRef, useState } from "react";
import { versoBridge } from "../bridge/client";
import { useFolderMedia } from "../hooks/useFolderMediaStore";
import type { TranslationCatalog } from "../i18n/types";
import type {
  FaceRegionDTO,
  FolderRuleDTO,
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  PhotoExportFormat,
  PhotoScanInsightDTO,
  SimilarPhotoMatchDTO,
  UILanguage,
} from "../types/domain";
import { composeLocalPhotoCaption, predictDateForPhoto } from "../utils/aiPredictions";
import { formatExistingExifDate, parseNaturalDate } from "../utils/dateParser";
import {
  searchLocalPlaces,
  searchOpenStreetMapPlaces,
  type PlaceSuggestion,
} from "../utils/placeSearch";
import { filterMediaBySearch, type SearchToken } from "../utils/mediaSearch";
import { parseSpokenPhotoStory } from "../utils/storyVoiceParser";
import { detectDesktopPlatform } from "../utils/platform";
import { buildThumbUrl } from "../utils/thumbUrl";
import { computeRollNeighborSuggestions } from "../utils/visualConcepts";
import { CreateContactModal } from "./CreateContactModal";
import { ExportPhotosDialog } from "./ExportPhotosDialog";
import { FaceTagModal } from "./FaceTagModal";
import { FinderViewSwitcher, type FinderViewMode } from "./FinderViewSwitcher";
import { MediaViewRenderer } from "./MediaViewRenderer";
import { PeopleClusterBanner } from "./PeopleClusterBanner";
import { PhotoLoupeModal } from "./PhotoLoupeModal";
import { PhotoRestorationModal } from "./PhotoRestorationModal";
import { SfIcon } from "./SfIcons";
import { SmartSearchBar, type SearchScope } from "./SmartSearchBar";
import { VirtualizedPhotoGrid } from "./VirtualizedPhotoGrid";

type StudioFilter = "all" | "missingDate" | "missingPlace" | "incomplete";

interface VersoStudioProps {
  rule: FolderRuleDTO;
  selectedSubfolderPath: string | null;
  onSelectSubfolderPath: (path: string | null) => void;
  viewMode: FinderViewMode;
  onChangeViewMode: (mode: FinderViewMode) => void;
  language: UILanguage;
  t: TranslationCatalog;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  subsetFilter?: ((item: MediaMetadataDTO) => boolean) | null;
  hidePeopleBanner?: boolean;
  compactDrilldownMode?: boolean;
  onQuickLook: (filePath: string) => void;
  onStatusNotice: (message: string) => void;
  onError: (message: string) => void;
}

function formatPhotoPlace(item: MediaMetadataDTO): string | null {
  const parts = [item.sublocation, item.city, item.state, item.country].filter((v): v is string =>
    Boolean(v && v.trim().length > 0),
  );
  if (parts.length > 0) return parts.join(", ");
  if (item.gps) {
    return `${item.gps.latitude.toFixed(4)}, ${item.gps.longitude.toFixed(4)}`;
  }
  return null;
}

function hasPhotoDate(item: MediaMetadataDTO): boolean {
  return Boolean(item.captureDateRaw && item.captureDateRaw.trim().length > 0);
}

function hasPhotoPlace(item: MediaMetadataDTO): boolean {
  return Boolean(formatPhotoPlace(item));
}

function hasPhotoPeople(item: MediaMetadataDTO): boolean {
  return Boolean(
    (item.people && item.people.length > 0) ||
    (item.faceRegions && item.faceRegions.some((f) => f.name.trim().length > 0)),
  );
}

function hasPhotoCaption(item: MediaMetadataDTO): boolean {
  return Boolean(item.caption && item.caption.trim().length > 0);
}

function isPhotoIncomplete(item: MediaMetadataDTO): boolean {
  return (
    !hasPhotoDate(item) || !hasPhotoPlace(item) || !hasPhotoPeople(item) || !hasPhotoCaption(item)
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface FieldSummary {
  status: "value" | "missing" | "mixed";
  display: string;
}

function summarizeField(
  values: Array<string | null>,
  missingLabel: string,
  mixedLabel: string,
): FieldSummary {
  const present = values.filter((v): v is string => Boolean(v && v.trim().length > 0));
  if (present.length === 0) {
    return { status: "missing", display: missingLabel };
  }
  const unique = Array.from(new Set(present));
  if (present.length === values.length && unique.length === 1) {
    return { status: "value", display: unique[0] };
  }
  return {
    status: "mixed",
    display: `${mixedLabel} (${present.length}/${values.length})`,
  };
}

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
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const lastClickedIndexRef = useRef<number | null>(null);
  const calendarInputRef = useRef<HTMLInputElement | null>(null);

  // Face tagging modal state
  const [faceModalPhoto, setFaceModalPhoto] = useState<MediaMetadataDTO | null>(null);

  // Single smart date state
  const [dateInput, setDateInput] = useState("");
  const parsedDate = useMemo(() => parseNaturalDate(dateInput, language), [dateInput, language]);

  // Single hybrid location search state (one unified box for city, museum, or free-form spot)
  const [placeQuery, setPlaceQuery] = useState("");
  const [localResults, setLocalResults] = useState<PlaceSuggestion[]>([]);
  const [osmResults, setOsmResults] = useState<PlaceSuggestion[]>([]);
  const [searchingOsm, setSearchingOsm] = useState(false);
  const [selectedPlace, setSelectedPlace] = useState<PlaceSuggestion | null>(null);

  // People & story state
  const [peopleInput, setPeopleInput] = useState("");
  const [peopleContactResults, setPeopleContactResults] = useState<string[]>([]);
  const [peopleDropdownOpen, setPeopleDropdownOpen] = useState(false);
  const [createContactInitialName, setCreateContactInitialName] = useState<string | null>(null);
  const [captionInput, setCaptionInput] = useState("");
  const supportsAppleContacts = detectDesktopPlatform() !== "windows";

  const [applying, setApplying] = useState(false);
  const [canUndoMetadata, setCanUndoMetadata] = useState(false);
  const [lastStampedPreset, setLastStampedPreset] = useState<{
    dateInput: string;
    placeQuery: string;
    selectedPlace: PlaceSuggestion | null;
  } | null>(null);
  const [scanInsights, setScanInsights] = useState<Record<string, PhotoScanInsightDTO>>({});
  const scanReqSeqRef = useRef(0);
  const [dismissedPredictionKeys, setDismissedPredictionKeys] = useState<Set<string>>(new Set());
  const [similarPrompt, setSimilarPrompt] = useState<{
    matches: SimilarPhotoMatchDTO[];
    patch: MediaMetadataPatchDTO;
    summaryLabel: string;
  } | null>(null);
  const [propagatingSimilar, setPropagatingSimilar] = useState(false);

  // Loupe lightbox, Color Restoration, Export dialog, and 100% On-Device Voice Storyteller state
  const [loupeIndex, setLoupeIndex] = useState<number | null>(null);
  const [restoreModalPhoto, setRestoreModalPhoto] = useState<MediaMetadataDTO | null>(null);
  const [splittingScan, setSplittingScan] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportingPhotos, setExportingPhotos] = useState(false);
  const [isDictating, setIsDictating] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");

  // Reset selection & scope when switching parent rule or sidebar subfolder
  useEffect(() => {
    setSelectedPaths(new Set());
    lastClickedIndexRef.current = null;
    setSearchScope("current");
    scanReqSeqRef.current += 1;
    setScanInsights({});
    setSimilarPrompt(null);
  }, [rule.id, selectedSubfolderPath]);

  const effectiveSubfolderPath = searchScope === "parent" ? null : selectedSubfolderPath;

  const { items, loading, streamingMetadata, reload, applyUpdatedItemsInPlace } = useFolderMedia(
    rule.id,
    effectiveSubfolderPath,
    onError,
  );

  // Prune stale selections if folder contents changed
  useEffect(() => {
    setSelectedPaths((prev) => {
      if (prev.size === 0) return prev;
      const valid = new Set(items.map((i) => i.filePath));
      let dropped = false;
      for (const p of prev) {
        if (!valid.has(p)) {
          dropped = true;
          break;
        }
      }
      if (!dropped) return prev;
      const next = new Set<string>();
      for (const p of prev) {
        if (valid.has(p)) next.add(p);
      }
      return next;
    });
  }, [items]);

  // Known people across the entire parent folder for fast face-name autocomplete
  const knownPeople = useMemo(() => {
    const seen = new Set<string>();
    const names: string[] = [];
    for (const item of items) {
      for (const p of item.people ?? []) {
        const trimmed = p.trim();
        if (trimmed && !seen.has(trimmed.toLowerCase())) {
          seen.add(trimmed.toLowerCase());
          names.push(trimmed);
        }
      }
      for (const f of item.faceRegions ?? []) {
        const trimmed = f.name.trim();
        if (trimmed && !seen.has(trimmed.toLowerCase())) {
          seen.add(trimmed.toLowerCase());
          names.push(trimmed);
        }
      }
    }
    return names.sort((a, b) => a.localeCompare(b));
  }, [items]);

  // Active person token after the last comma in the side-panel People input
  const activePeopleToken = useMemo(() => {
    const parts = peopleInput.split(",");
    return (parts[parts.length - 1] ?? "").trim();
  }, [peopleInput]);

  useEffect(() => {
    if (activePeopleToken.length < 2) {
      setPeopleContactResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void versoBridge
        .invoke("searchContacts", { query: activePeopleToken })
        .then((res) => {
          if (!cancelled) setPeopleContactResults(res);
        })
        .catch(() => {
          if (!cancelled) setPeopleContactResults([]);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activePeopleToken]);

  const studioPeopleSuggestions = useMemo(() => {
    const q = activePeopleToken.toLowerCase();
    if (q.length < 2) return [];
    const seen = new Set<string>();
    const out: Array<{ name: string; source: "contacts" | "folder" }> = [];
    for (const c of peopleContactResults) {
      const key = c.toLowerCase();
      if (!seen.has(key) && key !== q) {
        seen.add(key);
        out.push({ name: c, source: "contacts" });
      }
    }
    for (const p of knownPeople) {
      const key = p.toLowerCase();
      if (!seen.has(key) && key !== q && key.includes(q)) {
        seen.add(key);
        out.push({ name: p, source: "folder" });
      }
    }
    return out.slice(0, 6);
  }, [activePeopleToken, knownPeople, peopleContactResults]);

  const hasExactStudioContact = useMemo(() => {
    const q = activePeopleToken.toLowerCase();
    if (!q) return false;
    return peopleContactResults.some((c) => c.trim().toLowerCase() === q);
  }, [activePeopleToken, peopleContactResults]);

  const showStudioCreateContact =
    supportsAppleContacts && activePeopleToken.length >= 2 && !hasExactStudioContact;

  const replaceActivePeopleToken = (chosenName: string) => {
    const parts = peopleInput.split(",");
    parts[parts.length - 1] = parts.length > 1 ? ` ${chosenName}` : chosenName;
    setPeopleInput(parts.join(","));
    setPeopleDropdownOpen(false);
  };

  // Items are scoped by selectedSubfolderPath at the native layer and optionally narrowed by an Overview drilldown
  const folderScopedItems = useMemo(
    () => (subsetFilter ? items.filter(subsetFilter) : items),
    [items, subsetFilter],
  );

  // Filter counts & visible items
  const filterCounts = useMemo(() => {
    let missingDate = 0;
    let missingPlace = 0;
    let incomplete = 0;
    for (const item of folderScopedItems) {
      if (!hasPhotoDate(item)) missingDate += 1;
      if (!hasPhotoPlace(item)) missingPlace += 1;
      if (isPhotoIncomplete(item)) incomplete += 1;
    }
    return { all: folderScopedItems.length, missingDate, missingPlace, incomplete };
  }, [folderScopedItems]);

  const hasActiveSearch = searchQuery.trim().length > 0 || searchTokens.length > 0;

  const visibleItems = useMemo(() => {
    let base: MediaMetadataDTO[];
    switch (filter) {
      case "missingDate":
        base = folderScopedItems.filter((i) => !hasPhotoDate(i));
        break;
      case "missingPlace":
        base = folderScopedItems.filter((i) => !hasPhotoPlace(i));
        break;
      case "incomplete":
        base = folderScopedItems.filter(isPhotoIncomplete);
        break;
      default:
        base = folderScopedItems;
        break;
    }
    return filterMediaBySearch(base, searchQuery, searchTokens, scanInsights);
  }, [folderScopedItems, filter, scanInsights, searchQuery, searchTokens]);

  // Group visible items by relativeFolder when viewing All Subfolders with multiple folders
  const groupedSections = useMemo(() => {
    const groups: Array<{
      folder: string;
      entries: Array<{ item: MediaMetadataDTO; flatIndex: number }>;
    }> = [];
    const byFolder = new Map<string, Array<{ item: MediaMetadataDTO; flatIndex: number }>>();
    visibleItems.forEach((item, flatIndex) => {
      const key = item.relativeFolder ?? "";
      let list = byFolder.get(key);
      if (!list) {
        list = [];
        byFolder.set(key, list);
        groups.push({ folder: key, entries: list });
      }
      list.push({ item, flatIndex });
    });
    return groups;
  }, [visibleItems]);

  const showFolderHeaders = groupedSections.length > 1;

  // Hybrid place search: instant offline local database + debounced OpenStreetMap enrichment
  useEffect(() => {
    const trimmed = placeQuery.trim();
    if (selectedPlace || trimmed.length < 2) {
      setLocalResults([]);
      setOsmResults([]);
      setSearchingOsm(false);
      return;
    }

    setLocalResults(searchLocalPlaces(trimmed, 5));

    if (trimmed.length < 3) {
      setOsmResults([]);
      setSearchingOsm(false);
      return;
    }

    const controller = new AbortController();
    setSearchingOsm(true);
    const timer = window.setTimeout(() => {
      void searchOpenStreetMapPlaces(trimmed, language, controller.signal)
        .then((remote) => {
          if (!controller.signal.aborted) {
            setOsmResults(remote);
          }
        })
        .catch(() => {
          // Offline or aborted: local results remain available
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setSearchingOsm(false);
          }
        });
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [language, placeQuery, selectedPlace]);

  // Keep OpenStreetMap POIs (museums, parks, streets) even when the city itself is in localResults
  const mergedSuggestions = useMemo(() => {
    const localCityKeys = new Set(
      localResults.map((r) => `${r.city.toLowerCase()}|${r.country.toLowerCase()}`),
    );
    const filteredOsm = osmResults.filter((r) => {
      if (r.sublocation) return true;
      return !localCityKeys.has(`${r.city.toLowerCase()}|${r.country.toLowerCase()}`);
    });
    return [...localResults, ...filteredOsm].slice(0, 8);
  }, [localResults, osmResults]);

  const selectedItems = useMemo(
    () => items.filter((item) => selectedPaths.has(item.filePath)),
    [items, selectedPaths],
  );

  const currentSummary = useMemo(() => {
    if (selectedItems.length === 0) return null;
    return {
      date: summarizeField(
        selectedItems.map((i) => formatExistingExifDate(i.captureDateRaw, language)),
        t.studioValueMissing,
        t.studioValueMixed,
      ),
      place: summarizeField(
        selectedItems.map((i) => formatPhotoPlace(i)),
        t.studioValueMissing,
        t.studioValueMixed,
      ),
      people: summarizeField(
        selectedItems.map((i) => {
          const names = Array.from(
            new Set([
              ...(i.people ?? []),
              ...(i.faceRegions ?? []).map((f) => f.name.trim()).filter(Boolean),
            ]),
          );
          return names.length > 0 ? names.join(", ") : null;
        }),
        t.studioValueNone,
        t.studioValueMixed,
      ),
      story: summarizeField(
        selectedItems.map((i) => (i.caption && i.caption.trim() ? i.caption.trim() : null)),
        t.studioValueNone,
        t.studioValueMixed,
      ),
    };
  }, [selectedItems, language, t]);

  const handleTileClick = (index: number, filePath: string, event: React.MouseEvent) => {
    if (event.shiftKey && lastClickedIndexRef.current !== null) {
      const start = Math.min(lastClickedIndexRef.current, index);
      const end = Math.max(lastClickedIndexRef.current, index);
      setSelectedPaths((prev) => {
        const next = new Set(prev);
        for (let i = start; i <= end; i += 1) {
          if (visibleItems[i]) {
            next.add(visibleItems[i].filePath);
          }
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

    // 1. Date (single smart field)
    if (parsedDate) {
      patch.exifDateString = parsedDate.exifDateString;
      patch.iptcDateString = parsedDate.iptcDateString;
      hasAnyField = true;
    }

    // 2. Location (single unified field: selected place OR free-form venue/city)
    if (selectedPlace) {
      patch.gps = { latitude: selectedPlace.latitude, longitude: selectedPlace.longitude };
      patch.city = selectedPlace.city;
      patch.state = selectedPlace.state;
      patch.country = selectedPlace.country;
      if (selectedPlace.sublocation) {
        patch.sublocation = selectedPlace.sublocation;
      }
      hasAnyField = true;
    } else if (placeQuery.trim()) {
      patch.sublocation = placeQuery.trim();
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
    } else if (parsedDate?.circaCaption) {
      patch.caption = parsedDate.circaCaption;
    }

    return hasAnyField ? patch : null;
  };

  const handleApplyBatch = async (advanceToNext = false) => {
    if (selectedPaths.size === 0) return;
    const patch = buildPatch();
    if (!patch) return;

    const stampedSet = new Set(selectedPaths);
    const snapshotDate = dateInput.trim();
    const snapshotPlaceQuery = placeQuery.trim();
    const snapshotSelectedPlace = selectedPlace;

    setApplying(true);
    try {
      const res = await versoBridge.invoke("applyMetadataBatch", {
        filePaths: Array.from(selectedPaths),
        patch,
      });
      setCanUndoMetadata(res.canUndoMetadata);
      if (snapshotDate || snapshotPlaceQuery || snapshotSelectedPlace) {
        setLastStampedPreset({
          dateInput: snapshotDate,
          placeQuery: snapshotPlaceQuery,
          selectedPlace: snapshotSelectedPlace,
        });
      }
      if (res.updatedCount > 0) {
        onStatusNotice(
          language === "en"
            ? `Saved metadata to ${res.updatedCount} photo(s).`
            : `Métadonnées enregistrées sur ${res.updatedCount} photo(s).`,
        );
      }
      if (res.updatedItems && res.updatedItems.length > 0) {
        applyUpdatedItemsInPlace(res.updatedItems);
      } else {
        await reload(true);
      }

      // Query cached local scene feature prints to offer 1-click propagation to visually similar same-scene photos
      const hasDatePatch = Boolean(patch.exifDateString);
      const hasPlacePatch = Boolean(patch.gps || patch.city || patch.sublocation);
      const anchorPath = Array.from(stampedSet)[0];
      if (res.updatedCount > 0 && anchorPath && (hasDatePatch || hasPlacePatch)) {
        const propPatch: MediaMetadataPatchDTO = {};
        const summaryParts: string[] = [];
        if (hasDatePatch) {
          propPatch.exifDateString = patch.exifDateString;
          propPatch.iptcDateString = patch.iptcDateString;
          if (parsedDate?.displayLabel) summaryParts.push(parsedDate.displayLabel);
          else if (snapshotDate) summaryParts.push(snapshotDate);
        }
        if (hasPlacePatch) {
          if (patch.gps) propPatch.gps = patch.gps;
          if (patch.city) propPatch.city = patch.city;
          if (patch.state) propPatch.state = patch.state;
          if (patch.country) propPatch.country = patch.country;
          if (patch.sublocation) propPatch.sublocation = patch.sublocation;
          const placeDisp = snapshotSelectedPlace
            ? snapshotSelectedPlace.sublocation
              ? `${snapshotSelectedPlace.sublocation}, ${snapshotSelectedPlace.city}`
              : snapshotSelectedPlace.city || snapshotSelectedPlace.label
            : snapshotPlaceQuery;
          if (placeDisp) summaryParts.push(placeDisp);
        }
        const summaryLabel = summaryParts.join(" · ");
        void versoBridge
          .invoke("findVisuallySimilarPhotos", {
            ruleID: rule.id,
            anchorFilePath: anchorPath,
            relativeSubfolderPath: effectiveSubfolderPath,
            maxResults: 24,
            minSimilarityPct: 74,
          })
          .then((simRes) => {
            const actionable = simRes.matches.filter(
              (m) =>
                !stampedSet.has(m.filePath) &&
                ((hasDatePatch && !m.hasDate) || (hasPlacePatch && !m.hasPlace)),
            );
            if (actionable.length > 0) {
              setSimilarPrompt({
                matches: actionable,
                patch: propPatch,
                summaryLabel,
              });
            } else {
              setSimilarPrompt(null);
            }
          })
          .catch(() => {});
      }

      if (advanceToNext && visibleItems.length > 1) {
        let lastIdx = -1;
        visibleItems.forEach((item, idx) => {
          if (stampedSet.has(item.filePath)) lastIdx = idx;
        });
        const afterCandidates = visibleItems.slice(lastIdx + 1);
        const nextIncomplete = afterCandidates.find(
          (item) => !stampedSet.has(item.filePath) && (!hasPhotoDate(item) || !hasPhotoPlace(item)),
        );
        const nextItem =
          nextIncomplete ??
          afterCandidates.find((item) => !stampedSet.has(item.filePath)) ??
          visibleItems.find((item) => !stampedSet.has(item.filePath));
        if (nextItem) {
          const nextIdx = visibleItems.findIndex((i) => i.filePath === nextItem.filePath);
          setSelectedPaths(new Set([nextItem.filePath]));
          lastClickedIndexRef.current = nextIdx >= 0 ? nextIdx : null;
          setDateInput("");
          setPlaceQuery("");
          setSelectedPlace(null);
          setPeopleInput("");
          setCaptionInput("");
        }
      }
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setApplying(false);
    }
  };

  const handleSaveFaces = async (photoPath: string, faces: FaceRegionDTO[]) => {
    setApplying(true);
    try {
      const res = await versoBridge.invoke("applyMetadataBatch", {
        filePaths: [photoPath],
        patch: { faceRegions: faces },
      });
      setCanUndoMetadata(res.canUndoMetadata);
      const namedCount = faces.filter((f) => f.name.trim().length > 0).length;
      onStatusNotice(
        language === "en"
          ? `Saved ${faces.length} face(s) (${namedCount} named).`
          : `${faces.length} visage(s) enregistré(s) (${namedCount} nommé(s)).`,
      );
      if (res.updatedItems && res.updatedItems.length > 0) {
        applyUpdatedItemsInPlace(res.updatedItems);
      } else {
        await reload(true);
      }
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
            : `Métadonnées annulées sur ${res.updatedCount} photo(s).`,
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
      setApplying(false);
    }
  };

  const selectedCount = selectedPaths.size;
  const singleSelected = selectedItems.length === 1 ? selectedItems[0] : null;
  const allVisibleSelected =
    visibleItems.length > 0 && visibleItems.every((item) => selectedPaths.has(item.filePath));

  // Read cached startup scan insights from local SQLite (forceIndex: false -> 0 ms Vision OCR during navigation)
  useEffect(() => {
    const hasLocalPhotos = folderScopedItems.some(
      (i) => i.mediaKind === "photo" && !i.isCloudEvicted,
    );
    if (!hasLocalPhotos || streamingMetadata || Object.keys(scanInsights).length > 0) {
      return;
    }
    const seq = ++scanReqSeqRef.current;
    void versoBridge
      .invoke("analyzeFolderScans", {
        ruleID: rule.id,
        relativeSubfolderPath: effectiveSubfolderPath,
        forceIndex: false,
      })
      .then((res) => {
        if (seq === scanReqSeqRef.current) {
          setScanInsights(res.insights);
        }
      })
      .catch(() => {});
  }, [effectiveSubfolderPath, folderScopedItems, rule.id, scanInsights, streamingMetadata]);

  // Verifiable side-panel suggestions strictly for missing metadata fields (never auto-written)
  const pendingPrintedDateSuggestion = useMemo(() => {
    for (const item of selectedItems) {
      if (hasPhotoDate(item)) continue;
      const ins = scanInsights[item.filePath];
      if (ins?.suggestedDateISO) {
        return {
          filePath: item.filePath,
          isoDate: ins.suggestedDateISO,
          rawStamp: ins.suggestedDateRaw ?? ins.suggestedDateISO,
        };
      }
    }
    return null;
  }, [scanInsights, selectedItems]);

  const pendingVersoStorySuggestion = useMemo(() => {
    for (const item of selectedItems) {
      if (hasPhotoCaption(item)) continue;
      const ins = scanInsights[item.filePath];
      if (ins?.suggestedStoryText) {
        return {
          filePath: item.filePath,
          text: ins.suggestedStoryText,
        };
      }
    }
    return null;
  }, [scanInsights, selectedItems]);

  const pendingRotationSuggestion = useMemo(() => {
    if (!singleSelected) return null;
    const ins = scanInsights[singleSelected.filePath];
    if (ins && ins.suggestedRotationDeg !== 0) {
      return {
        filePath: singleSelected.filePath,
        degrees: ins.suggestedRotationDeg,
      };
    }
    return null;
  }, [scanInsights, singleSelected]);

  const neighborSuggestions = useMemo(
    () => computeRollNeighborSuggestions(selectedItems, folderScopedItems),
    [folderScopedItems, selectedItems],
  );

  const pendingPredictedDateSuggestion = useMemo(() => {
    for (const item of selectedItems) {
      if (hasPhotoDate(item)) continue;
      const pred = predictDateForPhoto(
        item,
        folderScopedItems,
        scanInsights[item.filePath],
        language,
        dismissedPredictionKeys,
      );
      if (pred && pred.source !== "ocr") {
        return pred;
      }
    }
    return null;
  }, [dismissedPredictionKeys, folderScopedItems, language, scanInsights, selectedItems]);

  const pendingLocalCaptionSuggestion = useMemo(() => {
    if (!singleSelected || hasPhotoCaption(singleSelected)) return null;
    return composeLocalPhotoCaption(
      singleSelected,
      scanInsights[singleSelected.filePath],
      language,
      dismissedPredictionKeys,
    );
  }, [dismissedPredictionKeys, language, scanInsights, singleSelected]);

  const handleDismissPrediction = async (dismissKey: string, kind: "pred_date" | "ai_caption") => {
    setDismissedPredictionKeys((prev) => {
      const next = new Set(prev);
      next.add(dismissKey);
      return next;
    });
    await versoBridge.invoke("dismissAISuggestions", { keys: [dismissKey], kind }).catch(() => {});
  };

  const handleApplySimilarPropagation = async () => {
    if (!similarPrompt || similarPrompt.matches.length === 0) return;
    setPropagatingSimilar(true);
    try {
      const targets = similarPrompt.matches.map((m) => m.filePath);
      const res = await versoBridge.invoke("applyMetadataBatch", {
        filePaths: targets,
        patch: similarPrompt.patch,
      });
      setCanUndoMetadata(res.canUndoMetadata);
      if (res.updatedCount > 0) {
        onStatusNotice(t.similarSceneAppliedNotice.replace("{count}", String(res.updatedCount)));
      }
      setSimilarPrompt(null);
      if (res.updatedItems && res.updatedItems.length > 0) {
        applyUpdatedItemsInPlace(res.updatedItems);
      } else {
        await reload(true);
      }
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setPropagatingSimilar(false);
    }
  };

  const handleDismissScanSuggestion = async (
    filePath: string,
    kind: "ocr_date" | "ocr_story" | "rotation",
  ) => {
    const dismissKey = `${kind}:${filePath}`;
    setScanInsights((prev) => {
      const existing = prev[filePath];
      if (!existing) return prev;
      const updated: PhotoScanInsightDTO = {
        ...existing,
        suggestedDateISO: kind === "ocr_date" ? null : existing.suggestedDateISO,
        suggestedDateRaw: kind === "ocr_date" ? null : existing.suggestedDateRaw,
        suggestedStoryText: kind === "ocr_story" ? null : existing.suggestedStoryText,
        suggestedRotationDeg: kind === "rotation" ? 0 : existing.suggestedRotationDeg,
      };
      return { ...prev, [filePath]: updated };
    });
    await versoBridge.invoke("dismissAISuggestions", { keys: [dismissKey], kind }).catch(() => {});
  };

  // Subscribe to live partial transcripts from native on-device speech engine
  useEffect(() => {
    const unsub = versoBridge.onVoiceTranscript((evt) => {
      setLiveTranscript(evt.transcript);
    });
    return () => {
      unsub();
    };
  }, []);

  const applyVoiceStoryFields = (transcriptText: string) => {
    const extracted = parseSpokenPhotoStory(transcriptText, knownPeople, language);
    if (!extracted.storyText) return;

    setCaptionInput(extracted.storyText);
    if (!dateInput.trim() && extracted.dateText) {
      setDateInput(extracted.dateText);
    }
    if (!selectedPlace && !placeQuery.trim()) {
      if (extracted.place) {
        setSelectedPlace(extracted.place);
        setPlaceQuery(extracted.place.label);
      } else if (extracted.placeText) {
        setPlaceQuery(extracted.placeText);
      }
    }
    if (!peopleInput.trim() && extracted.people.length > 0) {
      setPeopleInput(extracted.people.join(", "));
    }
    onStatusNotice(t.voiceDictateAppliedNotice);
  };

  const handleToggleVoiceDictation = async () => {
    if (isDictating) {
      setIsDictating(false);
      try {
        const res = await versoBridge.invoke("stopVoiceDictation");
        const finalText = res.transcript.trim() || liveTranscript.trim();
        setLiveTranscript("");
        if (finalText) {
          applyVoiceStoryFields(finalText);
        }
      } catch (err: unknown) {
        onError(err instanceof Error ? err.message : String(err));
      }
      return;
    }

    setLiveTranscript("");
    try {
      const startRes = await versoBridge.invoke("startVoiceDictation", { language });
      if (!startRes.started) {
        onError(startRes.error ?? "Voice dictation unavailable");
        return;
      }
      setIsDictating(true);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  const exportTargetItems = useMemo(
    () =>
      selectedItems.length > 0
        ? selectedItems.filter((i) => i.mediaKind === "photo" && !i.isCloudEvicted)
        : visibleItems.filter((i) => i.mediaKind === "photo" && !i.isCloudEvicted),
    [selectedItems, visibleItems],
  );

  const handleConfirmExport = async (options: {
    format: PhotoExportFormat;
    maxDimensionPx: number | null;
    alignFilesystemDates: boolean;
  }) => {
    const filePaths = exportTargetItems.map((i) => i.filePath);
    if (filePaths.length === 0) return;
    setExportingPhotos(true);
    try {
      const res = await versoBridge.invoke("exportPhotosNormalized", {
        filePaths,
        format: options.format,
        maxDimensionPx: options.maxDimensionPx,
        alignFilesystemDates: options.alignFilesystemDates,
      });
      setExportDialogOpen(false);
      if (res.exportedCount > 0) {
        onStatusNotice(
          language === "en"
            ? `Exported ${res.exportedCount} photo(s) to ${res.destinationDirectory ?? "folder"}.`
            : `${res.exportedCount} photo(s) exportée(s) vers ${res.destinationDirectory ?? "le dossier choisi"}.`,
        );
      } else if (res.firstError) {
        onError(res.firstError);
      }
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingPhotos(false);
    }
  };

  const handleSplitFlatbedScan = async (filePath: string) => {
    setSplittingScan(true);
    try {
      const res = await versoBridge.invoke("splitFlatbedScan", { filePath });
      if (res.detectedCount > 0) {
        onStatusNotice(
          language === "en"
            ? `Split & deskewed ${res.detectedCount} print(s) (original master preserved).`
            : `${res.detectedCount} photo(s) découpée(s) et redressée(s) (original conservé).`,
        );
        await reload(true);
      } else {
        onStatusNotice(
          res.message ??
            (language === "en"
              ? "No separate paper borders detected on this scan."
              : "Aucune bordure de photo distincte détectée sur ce scan."),
        );
      }
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setSplittingScan(false);
    }
  };

  const handleRotateSelected = async (degreesClockwise: number) => {
    const targets = selectedItems.filter((i) => i.mediaKind === "photo").map((i) => i.filePath);
    if (targets.length === 0) return;
    setApplying(true);
    try {
      const res = await versoBridge.invoke("rotateMediaLossless", {
        filePaths: targets,
        degreesClockwise,
      });
      if (res.updatedCount > 0) {
        onStatusNotice(
          language === "en"
            ? `Rotated ${res.updatedCount} photo(s) losslessly.`
            : `${res.updatedCount} photo(s) pivotée(s) sans perte.`,
        );
      }
      for (const fp of targets) {
        setScanInsights((prev) => {
          const ex = prev[fp];
          return ex ? { ...prev, [fp]: { ...ex, suggestedRotationDeg: 0 } } : prev;
        });
      }
      if (res.updatedItems && res.updatedItems.length > 0) {
        applyUpdatedItemsInPlace(res.updatedItems);
      } else {
        await reload(true);
      }
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setApplying(false);
    }
  };

  // Standard Apple photo-grid keyboard shortcuts (Cmd/Ctrl+A, Space Quick Look, Escape)
  useEffect(() => {
    const handleStudioKeys = (event: KeyboardEvent) => {
      if (faceModalPhoto || loupeIndex !== null || exportDialogOpen) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      const inEditable = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (inEditable) return;

      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "a") {
        if (visibleItems.length > 0) {
          event.preventDefault();
          setSelectedPaths(new Set(visibleItems.map((i) => i.filePath)));
        }
        return;
      }

      if (event.code === "Space" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const firstSelectedIdx = visibleItems.findIndex((i) => selectedPaths.has(i.filePath));
        if (firstSelectedIdx !== -1) {
          event.preventDefault();
          setLoupeIndex(firstSelectedIdx);
        }
        return;
      }

      if (event.key === "Escape" && selectedPaths.size > 0) {
        event.preventDefault();
        setSelectedPaths(new Set());
      }
    };

    window.addEventListener("keydown", handleStudioKeys);
    return () => window.removeEventListener("keydown", handleStudioKeys);
  }, [exportDialogOpen, faceModalPhoto, loupeIndex, selectedPaths, visibleItems]);
  const canApply = selectedCount > 0 && buildPatch() !== null && !applying;

  const renderTile = (item: MediaMetadataDTO, flatIndex: number) => {
    const isSelected = selectedPaths.has(item.filePath);
    const dateText = formatExistingExifDate(item.captureDateRaw, language);
    const placeText = formatPhotoPlace(item);
    const hasPeople = hasPhotoPeople(item);
    const hasStory = hasPhotoCaption(item);
    const thumbUrl = buildThumbUrl(item.filePath, 180, { mtime: item.modifiedAtUnixMs });

    return (
      <button
        key={item.filePath}
        type="button"
        className={`studio-tile ${isSelected ? "is-selected" : ""}`}
        onClick={(e) => handleTileClick(flatIndex, item.filePath, e)}
        onDoubleClick={() => setLoupeIndex(flatIndex)}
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
          <span className={`studio-tile-check ${isSelected ? "is-checked" : ""}`}>
            {isSelected ? "✓" : ""}
          </span>
          <div className="studio-tile-dots" aria-hidden="true">
            <span
              className={`studio-dot ${dateText ? "is-filled" : "is-missing"}`}
              title={`${t.studioFieldDate}: ${dateText ?? t.studioValueMissing}`}
            />
            <span
              className={`studio-dot ${placeText ? "is-filled" : "is-missing"}`}
              title={`${t.studioFieldPlace}: ${placeText ?? t.studioValueMissing}`}
            />
            <span
              className={`studio-dot ${hasPeople ? "is-filled" : "is-missing"}`}
              title={`${t.studioFieldPeople}: ${hasPeople ? (item.people?.join(", ") ?? "") : t.studioValueNone}`}
            />
            <span
              className={`studio-dot ${hasStory ? "is-filled" : "is-missing"}`}
              title={`${t.studioFieldStory}: ${hasStory ? item.caption : t.studioValueNone}`}
            />
          </div>
        </div>
        <div className="studio-tile-meta">
          <span className="studio-tile-name" title={item.filename}>
            {item.filename}
          </span>
          <span
            className={`studio-tile-sub ${dateText ? "" : "is-missing-text"}`}
            title={dateText ?? t.studioNoDateBadge}
          >
            {dateText ?? t.studioNoDateBadge}
            {placeText ? ` · ${item.sublocation ?? item.city ?? placeText}` : ""}
          </span>
        </div>
      </button>
    );
  };

  return (
    <div className="studio-layout">
      {/* LEFT: Contact Sheet Grid (supports recursive parent + nested subfolders) */}
      <div className="studio-grid-pane">
        <SmartSearchBar
          query={searchQuery}
          tokens={searchTokens}
          scope={searchScope}
          parentFolderName={rule.folderName}
          currentSubfolderPath={selectedSubfolderPath}
          items={folderScopedItems}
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
              <nav
                className="finder-path-bar"
                aria-label={t.studioFolderLabel}
                title={
                  effectiveSubfolderPath
                    ? `${rule.folderName}/${effectiveSubfolderPath}`
                    : rule.folderName
                }
              >
                <button
                  type="button"
                  className={`finder-path-crumb ${!effectiveSubfolderPath ? "is-current" : ""}`}
                  onClick={() => onSelectSubfolderPath(null)}
                >
                  <SfIcon name="folder" size={13} />
                  <span>{rule.folderName}</span>
                </button>
                {effectiveSubfolderPath &&
                  effectiveSubfolderPath
                    .split("/")
                    .filter(Boolean)
                    .map((seg, idx, arr) => {
                      const partialPath = arr.slice(0, idx + 1).join("/");
                      const isLast = idx === arr.length - 1;
                      return (
                        <span key={partialPath} className="finder-path-segment">
                          <SfIcon name="chevron.right" size={10} />
                          <button
                            type="button"
                            className={`finder-path-crumb ${isLast ? "is-current" : ""}`}
                            onClick={() => onSelectSubfolderPath(partialPath)}
                          >
                            <span>{seg}</span>
                          </button>
                        </span>
                      );
                    })}
              </nav>
            )}
            <span className="studio-count-pill">
              {visibleItems.length}/{folderScopedItems.length}
              {streamingMetadata ? " …" : ""}
            </span>
          </div>

          <div className="studio-toolbar-right">
            <FinderViewSwitcher value={viewMode} onChange={onChangeViewMode} t={t} />
            {canUndoMetadata && (
              <button
                type="button"
                className="btn btn-secondary studio-compact-btn"
                disabled={applying}
                onClick={() => void handleUndoMetadata()}
              >
                ↩ {t.studioUndoMetadataButton}
              </button>
            )}
            {exportTargetItems.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary studio-compact-btn"
                onClick={() => setExportDialogOpen(true)}
              >
                <SfIcon name="square.and.arrow.up" size={13} />
                <span>
                  {t.exportToolbarButton} ({exportTargetItems.length})
                </span>
              </button>
            )}
            {visibleItems.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary studio-compact-btn"
                onClick={() => {
                  if (allVisibleSelected) {
                    setSelectedPaths(new Set());
                  } else {
                    setSelectedPaths(new Set(visibleItems.map((i) => i.filePath)));
                  }
                }}
              >
                {allVisibleSelected ? t.studioDeselectAll : t.studioSelectAll}
              </button>
            )}
          </div>
        </div>

        {/* Missing-metadata quick filters for fast batch work */}
        {folderScopedItems.length > 0 && (
          <div className="studio-filter-bar">
            {(
              [
                { id: "all", label: t.studioFilterAll, count: filterCounts.all },
                {
                  id: "missingDate",
                  label: t.studioFilterMissingDate,
                  count: filterCounts.missingDate,
                },
                {
                  id: "missingPlace",
                  label: t.studioFilterMissingPlace,
                  count: filterCounts.missingPlace,
                },
                {
                  id: "incomplete",
                  label: t.studioFilterIncomplete,
                  count: filterCounts.incomplete,
                },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                className={`studio-filter-pill ${filter === f.id ? "is-active" : ""}`}
                onClick={() => setFilter(f.id)}
              >
                <span>{f.label}</span>
                <span className="studio-filter-count">{f.count}</span>
              </button>
            ))}
          </div>
        )}

        {similarPrompt && similarPrompt.matches.length > 0 && (
          <div
            className="similar-scene-banner"
            data-testid="similar-scene-propagation-banner"
            role="region"
          >
            <div className="similar-scene-banner-left">
              <div className="similar-scene-thumbs" aria-hidden="true">
                {similarPrompt.matches.slice(0, 4).map((m) => (
                  <img
                    key={m.filePath}
                    src={buildThumbUrl(m.filePath, 72)}
                    alt={m.filename}
                    className="similar-scene-thumb"
                  />
                ))}
              </div>
              <div className="similar-scene-copy">
                <div className="similar-scene-title">
                  <SfIcon name="sparkles" size={13} />
                  <span>
                    {t.similarSceneBannerTitle.replace(
                      "{count}",
                      String(similarPrompt.matches.length),
                    )}
                  </span>
                </div>
                <span className="form-row-hint">
                  {similarPrompt.summaryLabel}
                  {" · "}
                  {similarPrompt.matches[0]?.similarityPct}%
                </span>
              </div>
            </div>
            <div className="similar-scene-actions">
              <button
                type="button"
                className="btn btn-primary studio-compact-btn"
                data-testid="similar-scene-apply-btn"
                disabled={propagatingSimilar}
                onClick={() => void handleApplySimilarPropagation()}
              >
                {t.similarSceneApplyButton.replace("{count}", String(similarPrompt.matches.length))}
              </button>
              <button
                type="button"
                className="btn btn-quiet studio-compact-btn"
                disabled={propagatingSimilar}
                onClick={() => setSimilarPrompt(null)}
              >
                {t.similarSceneDismissButton}
              </button>
            </div>
          </div>
        )}

        {!hidePeopleBanner && folderScopedItems.length > 0 && (
          <PeopleClusterBanner
            ruleID={rule.id}
            relativeSubfolderPath={effectiveSubfolderPath}
            items={folderScopedItems}
            streamingMetadata={streamingMetadata}
            knownPeopleNames={knownPeople}
            language={language}
            t={t}
            variant="compact"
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
        )}

        {loading && items.length === 0 ? (
          <div className="studio-empty">{language === "en" ? "Loading…" : "Chargement…"}</div>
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
            currentSubfolderPath={effectiveSubfolderPath}
            selectedPaths={selectedPaths}
            language={language}
            t={t}
            onItemClick={handleTileClick}
            onQuickLook={(fp) => {
              const idx = visibleItems.findIndex((i) => i.filePath === fp);
              if (idx !== -1) setLoupeIndex(idx);
              else onQuickLook(fp);
            }}
          />
        ) : (
          <VirtualizedPhotoGrid
            scopeKey={`${rule.id}::${effectiveSubfolderPath ?? "*"}`}
            sections={
              showFolderHeaders
                ? groupedSections.map((section) => {
                    const allSectionSelected = section.entries.every((e) =>
                      selectedPaths.has(e.item.filePath),
                    );
                    return {
                      key: section.folder || "__root__",
                      entries: section.entries,
                      header: (
                        <div className="studio-folder-section-header">
                          <span className="studio-folder-section-title">
                            {section.folder || t.studioRootFolderOption}
                            <span className="meta-muted"> ({section.entries.length})</span>
                          </span>
                          <button
                            type="button"
                            className="btn btn-quiet"
                            onClick={() => {
                              setSelectedPaths((prev) => {
                                const next = new Set(prev);
                                if (allSectionSelected) {
                                  for (const e of section.entries) next.delete(e.item.filePath);
                                } else {
                                  for (const e of section.entries) next.add(e.item.filePath);
                                }
                                return next;
                              });
                            }}
                          >
                            {allSectionSelected ? t.studioDeselectAll : t.studioSelectFolderButton}
                          </button>
                        </div>
                      ),
                    };
                  })
                : [
                    {
                      key: "__single__",
                      entries: visibleItems.map((item, flatIndex) => ({ item, flatIndex })),
                    },
                  ]
            }
            renderTile={renderTile}
          />
        )}
      </div>

      {/* RIGHT: Current Metadata Summary + Batch Editor */}
      <aside className="studio-editor-pane">
        {selectedCount === 0 ? (
          <div className="studio-editor-empty">
            <p className="empty-body">{t.studioNoSelection}</p>
          </div>
        ) : (
          <div className="studio-editor-form">
            <div className="studio-selection-banner">
              <strong className="studio-selection-title">
                {singleSelected
                  ? singleSelected.filename
                  : language === "en"
                    ? `${selectedCount} photos selected`
                    : `${selectedCount} photos sélectionnées`}
              </strong>
              <button
                type="button"
                className="studio-deselect-btn"
                onClick={() => setSelectedPaths(new Set())}
              >
                {t.studioDeselectAll}
              </button>
            </div>

            {singleSelected && (
              <button
                type="button"
                className="studio-inspector-preview"
                data-testid="studio-inspector-preview-btn"
                title={t.loupeOpenButton}
                onClick={() => {
                  const idx = visibleItems.findIndex((i) => i.filePath === singleSelected.filePath);
                  if (idx !== -1) setLoupeIndex(idx);
                }}
              >
                <img
                  src={buildThumbUrl(singleSelected.filePath, 420, {
                    mtime: singleSelected.modifiedAtUnixMs,
                  })}
                  alt={singleSelected.filename}
                  className="studio-inspector-preview-img"
                />
                <span className="studio-inspector-preview-pill">
                  <SfIcon name="magnifyingglass" size={12} />
                  <span>{t.loupeOpenButton}</span>
                </span>
              </button>
            )}

            {/* CURRENT METADATA INSPECTOR */}
            {currentSummary && (
              <div className="grouped-tray studio-card studio-current-card">
                <div className="studio-card-title">
                  <SfIcon name="info.circle" size={14} />
                  <span>{t.studioCurrentHeading}</span>
                </div>
                <div className="studio-current-rows">
                  {(
                    [
                      { label: t.studioFieldDate, summary: currentSummary.date },
                      { label: t.studioFieldPlace, summary: currentSummary.place },
                      { label: t.studioFieldPeople, summary: currentSummary.people },
                      { label: t.studioFieldStory, summary: currentSummary.story },
                    ] as const
                  ).map((row) => (
                    <div key={row.label} className="studio-current-row">
                      <span className="studio-current-label">{row.label}</span>
                      <span
                        className={`studio-current-val ${
                          row.summary.status === "missing"
                            ? "is-missing"
                            : row.summary.status === "mixed"
                              ? "is-mixed"
                              : ""
                        }`}
                        title={row.summary.display}
                      >
                        {row.summary.display}
                      </span>
                    </div>
                  ))}
                </div>
                {singleSelected && (
                  <div className="studio-tech-footer">
                    {singleSelected.pixelWidth && singleSelected.pixelHeight
                      ? `${singleSelected.pixelWidth} × ${singleSelected.pixelHeight} px · `
                      : ""}
                    {formatBytes(singleSelected.fileSizeBytes)}
                    {singleSelected.relativeFolder ? ` · ${singleSelected.relativeFolder}` : ""}
                  </div>
                )}
              </div>
            )}

            {/* FACE TAGGING + LOUPE + LOSSLESS ROTATION + VOICE STORYTELLER */}
            {selectedItems.some((i) => i.mediaKind === "photo") && (
              <>
                <div className="studio-quick-tools-row">
                  {singleSelected && singleSelected.mediaKind === "photo" && (
                    <>
                      <button
                        type="button"
                        className="studio-faces-pill-btn"
                        style={{ flex: 1 }}
                        onClick={() => setFaceModalPhoto(singleSelected)}
                      >
                        <SfIcon name="person.crop.circle" size={16} />
                        <span>{t.studioTagFacesButton}</span>
                        {singleSelected.faceRegions && singleSelected.faceRegions.length > 0 && (
                          <span className="studio-faces-badge">
                            {singleSelected.faceRegions.length}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary studio-compact-btn"
                        onClick={() => {
                          const idx = visibleItems.findIndex(
                            (i) => i.filePath === singleSelected.filePath,
                          );
                          if (idx !== -1) setLoupeIndex(idx);
                        }}
                      >
                        {t.loupeOpenButton}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary studio-compact-btn"
                    title={t.rotateLeftTooltip}
                    disabled={applying}
                    onClick={() => void handleRotateSelected(270)}
                  >
                    ↺ 90°
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary studio-compact-btn"
                    title={t.rotateRightTooltip}
                    disabled={applying}
                    onClick={() => void handleRotateSelected(90)}
                  >
                    ↻ 90°
                  </button>
                </div>

                {singleSelected && singleSelected.mediaKind === "photo" && (
                  <div className="studio-quick-tools-row">
                    <button
                      type="button"
                      className="btn btn-secondary studio-compact-btn"
                      style={{ flex: 1 }}
                      onClick={() => setRestoreModalPhoto(singleSelected)}
                    >
                      <SfIcon name="sparkles" size={13} />
                      <span>{t.scanRestoreColorButton}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary studio-compact-btn"
                      style={{ flex: 1 }}
                      disabled={splittingScan}
                      onClick={() => void handleSplitFlatbedScan(singleSelected.filePath)}
                    >
                      <span>{splittingScan ? "…" : t.scanSplitFlatbedButton}</span>
                    </button>
                  </div>
                )}

                <div className="studio-voice-box">
                  <button
                    type="button"
                    className={`studio-voice-btn ${isDictating ? "is-recording" : ""}`}
                    onClick={() => void handleToggleVoiceDictation()}
                  >
                    <SfIcon name="mic" size={15} />
                    <span>{isDictating ? t.voiceDictateStopButton : t.voiceDictateButton}</span>
                  </button>
                  {isDictating && (
                    <span className="studio-voice-live">
                      {liveTranscript || t.voiceDictateListeningHint}
                    </span>
                  )}
                </div>
              </>
            )}

            {pendingRotationSuggestion && (
              <div className="studio-ai-suggestion" role="region">
                <div className="studio-ai-suggestion-text">
                  <SfIcon name="sparkles" size={13} />
                  <span>
                    {t.suggestionRotationLabel}{" "}
                    <strong>{pendingRotationSuggestion.degrees}°</strong>
                  </span>
                </div>
                <div className="studio-ai-suggestion-actions">
                  <button
                    type="button"
                    className="btn btn-primary studio-compact-btn"
                    disabled={applying}
                    onClick={() => void handleRotateSelected(pendingRotationSuggestion.degrees)}
                  >
                    {t.suggestionRotateAction}
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet studio-compact-btn"
                    onClick={() =>
                      void handleDismissScanSuggestion(
                        pendingRotationSuggestion.filePath,
                        "rotation",
                      )
                    }
                  >
                    {t.suggestionDismissAction}
                  </button>
                </div>
              </div>
            )}

            {lastStampedPreset && (
              <button
                type="button"
                className="btn btn-secondary studio-reuse-prev-btn"
                data-testid="studio-reuse-prev-btn"
                onClick={() => {
                  if (lastStampedPreset.dateInput) {
                    setDateInput(lastStampedPreset.dateInput);
                  }
                  if (lastStampedPreset.selectedPlace) {
                    setSelectedPlace(lastStampedPreset.selectedPlace);
                    setPlaceQuery("");
                  } else if (lastStampedPreset.placeQuery) {
                    setSelectedPlace(null);
                    setPlaceQuery(lastStampedPreset.placeQuery);
                  }
                }}
              >
                <SfIcon name="doc.on.doc" size={13} />
                <span>{t.studioReusePrevDatePlaceButton}</span>
              </button>
            )}

            {/* 1. WHEN (Single smart natural-language field + optional calendar picker) */}
            <div className="grouped-tray studio-card">
              <div className="studio-card-title">
                <SfIcon name="calendar" size={14} />
                <span>{t.studioWhenHeading}</span>
              </div>
              <div className="studio-date-row">
                <input
                  type="text"
                  className="input-field"
                  style={{ flex: 1 }}
                  placeholder={t.studioDateInputPlaceholder}
                  value={dateInput}
                  onChange={(e) => setDateInput(e.target.value)}
                />
                <button
                  type="button"
                  className="glass-icon-btn studio-calendar-icon-btn"
                  title={t.studioPickDateCalendarTitle}
                  aria-label={t.studioPickDateCalendarTitle}
                  onClick={() => {
                    const input = calendarInputRef.current;
                    if (!input) return;
                    if (typeof input.showPicker === "function") {
                      input.showPicker();
                    } else {
                      input.focus();
                      input.click();
                    }
                  }}
                >
                  <SfIcon name="calendar" size={15} />
                </button>
                <input
                  ref={calendarInputRef}
                  type="date"
                  className="studio-hidden-date"
                  min="1850-01-01"
                  max="2099-12-31"
                  tabIndex={-1}
                  onChange={(e) => {
                    if (e.target.value) {
                      setDateInput(e.target.value);
                    }
                  }}
                />
              </div>

              {dateInput.trim().length > 0 ? (
                parsedDate ? (
                  <div className="studio-date-parsed">
                    <span>✓ {parsedDate.displayLabel}</span>
                    <span className="studio-date-precision">{parsedDate.precisionLabel}</span>
                  </div>
                ) : (
                  <span className="studio-date-invalid">{t.studioDateInvalidHint}</span>
                )
              ) : (
                <span className="form-row-hint" title={t.studioScanPreservedNote}>
                  {t.studioDateExamplesHint}
                </span>
              )}

              {/* Verifiable date suggestions strictly when Date is missing */}
              {dateInput.trim().length === 0 &&
                currentSummary?.date.status === "missing" &&
                (pendingPrintedDateSuggestion ? (
                  <div className="studio-ai-suggestion" data-testid="ocr-date-suggestion">
                    <div className="studio-ai-suggestion-text">
                      <SfIcon name="sparkles" size={13} />
                      <span>
                        {t.suggestionPrintedDateLabel}{" "}
                        <strong>{pendingPrintedDateSuggestion.isoDate}</strong>{" "}
                        <span className="meta-muted">
                          (« {pendingPrintedDateSuggestion.rawStamp} »)
                        </span>
                      </span>
                    </div>
                    <div className="studio-ai-suggestion-actions">
                      <button
                        type="button"
                        className="btn btn-secondary studio-compact-btn"
                        onClick={() => setDateInput(pendingPrintedDateSuggestion.isoDate)}
                      >
                        {t.suggestionVerifyAction}
                      </button>
                      <button
                        type="button"
                        className="btn btn-quiet studio-compact-btn"
                        onClick={() =>
                          void handleDismissScanSuggestion(
                            pendingPrintedDateSuggestion.filePath,
                            "ocr_date",
                          )
                        }
                      >
                        {t.suggestionDismissAction}
                      </button>
                    </div>
                  </div>
                ) : pendingPredictedDateSuggestion ? (
                  <div className="studio-ai-suggestion" data-testid="predicted-date-suggestion">
                    <div className="studio-ai-suggestion-text">
                      <SfIcon name="sparkles" size={13} />
                      <span>
                        {t.suggestionEventDateLabel}{" "}
                        <strong>{pendingPredictedDateSuggestion.displayLabel}</strong>{" "}
                        <span className="meta-muted">
                          ({pendingPredictedDateSuggestion.confidence}% ·{" "}
                          {pendingPredictedDateSuggestion.reason})
                        </span>
                      </span>
                    </div>
                    <div className="studio-ai-suggestion-actions">
                      <button
                        type="button"
                        className="btn btn-secondary studio-compact-btn"
                        data-testid="verify-predicted-date-btn"
                        onClick={() => setDateInput(pendingPredictedDateSuggestion.dateInputValue)}
                      >
                        {t.suggestionVerifyAction}
                      </button>
                      <button
                        type="button"
                        className="btn btn-quiet studio-compact-btn"
                        onClick={() =>
                          void handleDismissPrediction(
                            pendingPredictedDateSuggestion.dismissKey,
                            "pred_date",
                          )
                        }
                      >
                        {t.suggestionDismissAction}
                      </button>
                    </div>
                  </div>
                ) : neighborSuggestions.neighborDateISO ? (
                  <div className="studio-ai-suggestion" data-testid="neighbor-date-suggestion">
                    <div className="studio-ai-suggestion-text">
                      <SfIcon name="sparkles" size={13} />
                      <span>
                        {t.suggestionNeighborSeriesLabel}{" "}
                        <strong>{neighborSuggestions.neighborDateISO}</strong>
                      </span>
                    </div>
                    <div className="studio-ai-suggestion-actions">
                      <button
                        type="button"
                        className="btn btn-secondary studio-compact-btn"
                        onClick={() => setDateInput(neighborSuggestions.neighborDateISO ?? "")}
                      >
                        {t.suggestionVerifyAction}
                      </button>
                    </div>
                  </div>
                ) : null)}
            </div>

            {/* 2. WHERE (Single unified hybrid Local + OpenStreetMap + free-form field) */}
            <div className="grouped-tray studio-card studio-card-places">
              <div className="studio-card-title">
                <SfIcon name="mappin.and.ellipse" size={14} />
                <span>{t.studioWhereHeading}</span>
              </div>

              {selectedPlace ? (
                <div className="studio-selected-place">
                  <div className="studio-selected-place-copy">
                    <span className="studio-place-main">
                      {selectedPlace.sublocation
                        ? `${selectedPlace.sublocation}, ${selectedPlace.city}`
                        : selectedPlace.label}
                    </span>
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
                  {(mergedSuggestions.length > 0 || searchingOsm) && (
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
                          <span className="studio-place-option-label" title={place.label}>
                            {place.sublocation ? (
                              <>
                                <strong>{place.sublocation}</strong> · {place.city}
                                {place.country ? `, ${place.country}` : ""}
                              </>
                            ) : (
                              place.label
                            )}
                          </span>
                          <span className="studio-place-source">
                            {place.source === "local" ? t.studioSourceLocal : t.studioSourceOsm}
                          </span>
                        </button>
                      ))}
                      {searchingOsm && (
                        <div className="studio-place-loading">{t.studioPlaceSearchingOsm}</div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Verifiable neighbor place suggestion strictly when Place is missing */}
              {!selectedPlace &&
                placeQuery.trim().length === 0 &&
                currentSummary?.place.status === "missing" &&
                neighborSuggestions.neighborPlaceText && (
                  <div className="studio-ai-suggestion" data-testid="neighbor-place-suggestion">
                    <div className="studio-ai-suggestion-text">
                      <SfIcon name="sparkles" size={13} />
                      <span>
                        {t.suggestionNeighborSeriesLabel}{" "}
                        <strong>{neighborSuggestions.neighborPlaceText}</strong>
                      </span>
                    </div>
                    <div className="studio-ai-suggestion-actions">
                      <button
                        type="button"
                        className="btn btn-secondary studio-compact-btn"
                        onClick={() => {
                          if (neighborSuggestions.neighborPlace) {
                            setSelectedPlace(neighborSuggestions.neighborPlace);
                          }
                          setPlaceQuery(neighborSuggestions.neighborPlaceText ?? "");
                        }}
                      >
                        {t.suggestionVerifyAction}
                      </button>
                    </div>
                  </div>
                )}
            </div>

            {/* 3. WHO & STORY */}
            <div className="grouped-tray studio-card">
              <div className="studio-card-title">
                <SfIcon name="person.crop.circle" size={14} />
                <span>{t.studioWhoWhatHeading}</span>
              </div>
              <div className="studio-place-search">
                <input
                  type="text"
                  className="input-field"
                  style={{ width: "100%" }}
                  placeholder={t.studioPeoplePlaceholder}
                  value={peopleInput}
                  onFocus={() => setPeopleDropdownOpen(true)}
                  onBlur={() => window.setTimeout(() => setPeopleDropdownOpen(false), 160)}
                  onChange={(e) => {
                    setPeopleInput(e.target.value);
                    setPeopleDropdownOpen(true);
                  }}
                />
                {peopleDropdownOpen &&
                  (studioPeopleSuggestions.length > 0 || showStudioCreateContact) && (
                    <div className="studio-place-dropdown">
                      {studioPeopleSuggestions.map((s) => (
                        <button
                          key={`${s.source}:${s.name}`}
                          type="button"
                          className="studio-place-option"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            replaceActivePeopleToken(s.name);
                          }}
                        >
                          <span className="studio-place-option-label">{s.name}</span>
                          <span className="studio-place-source">
                            {s.source === "contacts"
                              ? t.faceModalContactsHint
                              : language === "en"
                                ? "Folder"
                                : "Dossier"}
                          </span>
                        </button>
                      ))}
                      {showStudioCreateContact && (
                        <button
                          type="button"
                          className="studio-place-option create-contact-option"
                          data-testid="studio-create-contact-btn"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setPeopleDropdownOpen(false);
                            setCreateContactInitialName(activePeopleToken);
                          }}
                        >
                          <span className="studio-place-option-label">
                            + {t.createContactButtonLabel.replace("{name}", activePeopleToken)}
                          </span>
                          <span className="studio-place-source">{t.faceModalContactsHint}</span>
                        </button>
                      )}
                    </div>
                  )}
              </div>
              <textarea
                className="studio-textarea"
                rows={3}
                placeholder={t.studioCaptionPlaceholder}
                value={captionInput}
                onChange={(e) => setCaptionInput(e.target.value)}
              />

              {/* Verifiable scan/verso text or local AI caption suggestion strictly when Story is missing */}
              {captionInput.trim().length === 0 &&
                currentSummary?.story.status === "missing" &&
                (pendingVersoStorySuggestion ? (
                  <div className="studio-ai-suggestion" data-testid="ocr-story-suggestion">
                    <div className="studio-ai-suggestion-text">
                      <SfIcon name="sparkles" size={13} />
                      <span>
                        {t.suggestionVersoTextLabel}{" "}
                        <strong>« {pendingVersoStorySuggestion.text} »</strong>
                      </span>
                    </div>
                    <div className="studio-ai-suggestion-actions">
                      <button
                        type="button"
                        className="btn btn-secondary studio-compact-btn"
                        onClick={() => setCaptionInput(pendingVersoStorySuggestion.text)}
                      >
                        {t.suggestionInsertAction}
                      </button>
                      <button
                        type="button"
                        className="btn btn-quiet studio-compact-btn"
                        onClick={() =>
                          void handleDismissScanSuggestion(
                            pendingVersoStorySuggestion.filePath,
                            "ocr_story",
                          )
                        }
                      >
                        {t.suggestionDismissAction}
                      </button>
                    </div>
                  </div>
                ) : pendingLocalCaptionSuggestion ? (
                  <div className="studio-ai-suggestion" data-testid="ai-caption-suggestion">
                    <div className="studio-ai-suggestion-text">
                      <SfIcon name="sparkles" size={13} />
                      <span>
                        {t.suggestionCaptionLabel}{" "}
                        <strong>« {pendingLocalCaptionSuggestion.caption} »</strong>
                      </span>
                    </div>
                    <div className="studio-ai-suggestion-actions">
                      <button
                        type="button"
                        className="btn btn-secondary studio-compact-btn"
                        data-testid="insert-ai-caption-btn"
                        onClick={() => setCaptionInput(pendingLocalCaptionSuggestion.caption)}
                      >
                        {t.suggestionInsertAction}
                      </button>
                      <button
                        type="button"
                        className="btn btn-quiet studio-compact-btn"
                        onClick={() =>
                          void handleDismissPrediction(
                            pendingLocalCaptionSuggestion.dismissKey,
                            "ai_caption",
                          )
                        }
                      >
                        {t.suggestionDismissAction}
                      </button>
                    </div>
                  </div>
                ) : null)}
            </div>

            {selectedCount > 1 && (
              <span className="form-row-hint">{t.studioBatchLeaveBlankHint}</span>
            )}

            <div
              className="studio-apply-footer"
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && canApply) {
                  e.preventDefault();
                  void handleApplyBatch(true);
                }
              }}
            >
              <button
                type="button"
                className="btn btn-secondary studio-apply-pill-btn"
                disabled={!canApply}
                onClick={() => void handleApplyBatch(false)}
              >
                {t.studioApplyButton} ({selectedCount})
              </button>
              <button
                type="button"
                className="btn btn-primary studio-apply-pill-btn"
                data-testid="studio-apply-next-btn"
                disabled={!canApply}
                title={`${t.studioApplyAndNextButton} (⌘↵)`}
                onClick={() => void handleApplyBatch(true)}
              >
                {t.studioApplyAndNextButton}
              </button>
            </div>
          </div>
        )}
      </aside>

      {faceModalPhoto && (
        <FaceTagModal
          photo={faceModalPhoto}
          knownPeople={knownPeople}
          language={language}
          t={t}
          onClose={() => setFaceModalPhoto(null)}
          onSave={(faces) => handleSaveFaces(faceModalPhoto.filePath, faces)}
        />
      )}

      {loupeIndex !== null && (
        <PhotoLoupeModal
          items={visibleItems}
          activeIndex={loupeIndex}
          language={language}
          t={t}
          defaultInspectorOpen={true}
          onChangeIndex={(nextIdx) => {
            setLoupeIndex(nextIdx);
            const nextItem = visibleItems[nextIdx];
            if (nextItem) {
              setSelectedPaths(new Set([nextItem.filePath]));
            }
          }}
          onRotatePhoto={(fp, deg) => {
            setSelectedPaths(new Set([fp]));
            void handleRotateSelected(deg);
          }}
          onOpenFaceTagModal={(photo) => setFaceModalPhoto(photo)}
          onApplyMetadata={async (filePath, patch) => {
            const res = await versoBridge.invoke("applyMetadataBatch", {
              filePaths: [filePath],
              patch,
            });
            setCanUndoMetadata(res.canUndoMetadata);
            if (res.firstError && res.updatedCount === 0) {
              onError(res.firstError);
              return;
            }
            if (res.updatedCount > 0) {
              onStatusNotice(
                language === "en"
                  ? `Updated metadata on ${res.updatedCount} photo(s).`
                  : `Métadonnées mises à jour sur ${res.updatedCount} photo(s).`,
              );
              if (res.updatedItems && res.updatedItems.length > 0) {
                applyUpdatedItemsInPlace(res.updatedItems);
              } else {
                await reload(true);
              }
            }
          }}
          onNativeQuickLook={onQuickLook}
          onClose={() => setLoupeIndex(null)}
        />
      )}

      {restoreModalPhoto && (
        <PhotoRestorationModal
          photo={restoreModalPhoto}
          t={t}
          onClose={() => setRestoreModalPhoto(null)}
          onSavedCopy={(res) => {
            onStatusNotice(
              language === "en"
                ? `Saved restored copy: ${res.outputPath.split(/[\\/]/).pop() ?? res.outputPath}`
                : `Copie restaurée enregistrée : ${res.outputPath.split(/[\\/]/).pop() ?? res.outputPath}`,
            );
            void reload(true);
          }}
          onError={onError}
        />
      )}

      {exportDialogOpen && (
        <ExportPhotosDialog
          photoCount={exportTargetItems.length}
          language={language}
          t={t}
          exporting={exportingPhotos}
          onConfirm={(opts) => void handleConfirmExport(opts)}
          onClose={() => setExportDialogOpen(false)}
        />
      )}

      {createContactInitialName !== null && (
        <CreateContactModal
          initialName={createContactInitialName}
          photoFilePath={singleSelected?.filePath ?? null}
          photoMtimeMs={singleSelected?.modifiedAtUnixMs}
          faceCrop={
            singleSelected?.faceRegions?.[0]
              ? {
                  x: singleSelected.faceRegions[0].x,
                  y: singleSelected.faceRegions[0].y,
                  width: singleSelected.faceRegions[0].width,
                  height: singleSelected.faceRegions[0].height,
                }
              : null
          }
          language={language}
          t={t}
          onCreated={(res) => {
            setCreateContactInitialName(null);
            replaceActivePeopleToken(res.displayName);
            setPeopleContactResults((prev) =>
              prev.some((c) => c.toLowerCase() === res.displayName.toLowerCase())
                ? prev
                : [res.displayName, ...prev],
            );
            onStatusNotice(
              (res.alreadyExists
                ? t.createContactExistsNotice
                : t.createContactCreatedNotice
              ).replace("{name}", res.displayName),
            );
          }}
          onClose={() => setCreateContactInitialName(null)}
        />
      )}
    </div>
  );
}
