import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { versoBridge } from "../bridge/client";
import { useAIIndexRevision } from "../hooks/useAIIndexRevision";
import type { TranslationCatalog } from "../i18n/types";
import type {
  ApplyMetadataBatchResultDTO,
  FaceRegionDTO,
  FaceSuggestionDTO,
  MediaMetadataDTO,
  PeopleAnalysisDTO,
  UILanguage,
  UnknownFaceClusterDTO,
} from "../types/domain";
import {
  buildFaceTileGroups,
  countHiddenDuplicateCopies,
  formatFaceSourcePath,
  leafFolderLabel,
  middleTruncateFilename,
  type FaceTileDisplayGroup,
  type FaceTileSource,
} from "../utils/faceClusterDisplay";
import { detectDesktopPlatform } from "../utils/platform";
import { buildThumbUrl } from "../utils/thumbUrl";
import { CreateContactModal } from "./CreateContactModal";
import { SfIcon } from "./SfIcons";

interface FaceTileEntry extends FaceTileSource {
  modifiedAtUnixMs?: number;
  faceRegion: FaceRegionDTO;
  scorePct: number;
}

function IndeterminateCheckbox({
  checked,
  indeterminate,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  indeterminate: boolean;
  onChange: () => void;
  ariaLabel: string;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);
  return (
    <input
      ref={inputRef}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      aria-label={ariaLabel}
    />
  );
}

function renderDuplicateNotice(
  hiddenDupCount: number,
  totalCount: number,
  showDuplicateCopies: boolean,
  onToggle: () => void,
  t: TranslationCatalog,
) {
  if (hiddenDupCount <= 0) return null;
  const template = showDuplicateCopies
    ? hiddenDupCount === 1
      ? t.peopleClusterShowingDuplicateCopySingle
      : t.peopleClusterShowingDuplicateCopies
    : hiddenDupCount === 1
      ? t.peopleClusterDuplicateCopyGroupedSingle
      : t.peopleClusterDuplicateCopiesGrouped;
  const message = template
    .replace("{copies}", String(hiddenDupCount))
    .replace("{total}", String(totalCount));
  const buttonLabel = showDuplicateCopies
    ? t.peopleClusterGroupDuplicatesButton
    : t.peopleClusterShowAllFilesButton.replace("{total}", String(totalCount));
  return (
    <div className="people-cluster-dup-bar" data-testid="people-cluster-dup-bar">
      <span className="people-cluster-dup-bar-text">
        <SfIcon name="doc.on.doc" size={13} />
        <span>{message}</span>
      </span>
      <button
        type="button"
        className="btn btn-quiet studio-compact-btn people-cluster-dup-toggle"
        data-testid="people-cluster-dup-toggle"
        onClick={onToggle}
      >
        {buttonLabel}
      </button>
    </div>
  );
}

function FaceTileStrip({
  groups,
  showDuplicateCopies,
  checkedIDs,
  onToggleIDs,
  onExpandDuplicates,
  onQuickLook,
  t,
}: {
  groups: FaceTileDisplayGroup<FaceTileEntry>[];
  showDuplicateCopies: boolean;
  checkedIDs: Set<string>;
  onToggleIDs: (ids: string[], shouldCheck: boolean) => void;
  onExpandDuplicates: () => void;
  onQuickLook: (filePath: string) => void;
  t: TranslationCatalog;
}) {
  if (!showDuplicateCopies) {
    return (
      <div className="overview-suggestion-strip">
        {groups.map((group) => {
          const face = group.primary;
          const memberIDs = group.members.map((m) => m.id);
          const allChecked = memberIDs.every((id) => checkedIDs.has(id));
          const someChecked = memberIDs.some((id) => checkedIDs.has(id));
          const cropUrl = buildThumbUrl(face.filePath, 96, {
            mtime: face.modifiedAtUnixMs,
            crop: formatCropParam(face.faceRegion),
          });
          const folder = leafFolderLabel(face.relativeFolder);
          const fullSourcePath = formatFaceSourcePath(face.filename, face.relativeFolder);
          const tileTooltip = group.isDuplicateStack
            ? `${fullSourcePath}\n${t.peopleClusterStackTooltip.replace("{count}", String(group.members.length))}`
            : fullSourcePath;

          return (
            <label
              key={group.groupKey}
              className={`overview-suggestion-tile ${someChecked ? "is-checked" : ""} ${group.isDuplicateStack ? "is-stack" : ""}`}
              title={tileTooltip}
              onDoubleClick={() => onQuickLook(face.filePath)}
            >
              <div className="overview-suggestion-tile-head">
                <IndeterminateCheckbox
                  checked={allChecked}
                  indeterminate={someChecked && !allChecked}
                  onChange={() => onToggleIDs(memberIDs, !allChecked)}
                  ariaLabel={face.filename}
                />
                <span className="overview-suggestion-meta">{face.scorePct}%</span>
              </div>
              <div className="overview-suggestion-avatar-wrap">
                <img
                  src={cropUrl}
                  alt={face.filename}
                  loading="lazy"
                  decoding="async"
                  className="overview-suggestion-face"
                />
                {group.isDuplicateStack && (
                  <button
                    type="button"
                    className="overview-suggestion-stack-pill"
                    data-testid="face-tile-stack-badge"
                    title={t.peopleClusterStackTooltip.replace(
                      "{count}",
                      String(group.members.length),
                    )}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onExpandDuplicates();
                    }}
                  >
                    ×{group.members.length}
                  </button>
                )}
              </div>
              <div className="overview-suggestion-caption">
                <span className="overview-suggestion-filename">
                  {middleTruncateFilename(face.filename, 18)}
                </span>
                {folder && <span className="overview-suggestion-folder">{folder}</span>}
              </div>
            </label>
          );
        })}
      </div>
    );
  }

  const expandedEntries = groups.flatMap((group) =>
    group.members.map((face) => ({
      face,
      isDuplicateMember: group.isDuplicateStack,
    })),
  );

  return (
    <div className="overview-suggestion-strip">
      {expandedEntries.map(({ face, isDuplicateMember }) => {
        const checked = checkedIDs.has(face.id);
        const cropUrl = buildThumbUrl(face.filePath, 96, {
          mtime: face.modifiedAtUnixMs,
          crop: formatCropParam(face.faceRegion),
        });
        const folder = leafFolderLabel(face.relativeFolder);
        const fullSourcePath = formatFaceSourcePath(face.filename, face.relativeFolder);

        return (
          <label
            key={face.id}
            className={`overview-suggestion-tile ${checked ? "is-checked" : ""}`}
            title={fullSourcePath}
            onDoubleClick={() => onQuickLook(face.filePath)}
          >
            <div className="overview-suggestion-tile-head">
              <input
                type="checkbox"
                checked={checked}
                aria-label={face.filename}
                onChange={() => onToggleIDs([face.id], !checked)}
              />
              <span className="overview-suggestion-meta">{face.scorePct}%</span>
            </div>
            <div className="overview-suggestion-avatar-wrap">
              <img
                src={cropUrl}
                alt={face.filename}
                loading="lazy"
                decoding="async"
                className="overview-suggestion-face"
              />
            </div>
            <div className="overview-suggestion-caption">
              <span className="overview-suggestion-filename">
                {middleTruncateFilename(face.filename, 18)}
              </span>
              {folder && <span className="overview-suggestion-folder">{folder}</span>}
              {isDuplicateMember && (
                <span className="overview-suggestion-dup-pill">
                  {t.peopleClusterDuplicateBadge}
                </span>
              )}
            </div>
          </label>
        );
      })}
    </div>
  );
}

interface PeopleClusterBannerProps {
  ruleID: string;
  relativeSubfolderPath: string | null;
  items: MediaMetadataDTO[];
  streamingMetadata: boolean;
  knownPeopleNames: string[];
  language: UILanguage;
  t: TranslationCatalog;
  variant: "compact" | "section";
  onQuickLook: (filePath: string) => void;
  onBatchApplied: (result: ApplyMetadataBatchResultDTO, summaryMessage: string) => void;
  onError: (message: string) => void;
}

type SelectedGroupKey =
  { kind: "known"; personName: string } | { kind: "unknown"; clusterID: string };

function formatCropParam(r: FaceRegionDTO): string {
  return `${r.x.toFixed(4)},${r.y.toFixed(4)},${r.width.toFixed(4)},${r.height.toFixed(4)}`;
}

export function PeopleClusterBanner({
  ruleID,
  relativeSubfolderPath,
  items,
  streamingMetadata,
  knownPeopleNames,
  language,
  t,
  variant,
  onQuickLook,
  onBatchApplied,
  onError,
}: PeopleClusterBannerProps) {
  const [analysis, setAnalysis] = useState<PeopleAnalysisDTO | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState<SelectedGroupKey | null>(null);
  const [checkedIDs, setCheckedIDs] = useState<Set<string>>(new Set());
  const [clusterNameInput, setClusterNameInput] = useState("");
  const [contactMatches, setContactMatches] = useState<string[]>([]);
  const [nameDropdownOpen, setNameDropdownOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [creatingContactOpen, setCreatingContactOpen] = useState(false);
  const [contactCreatedNotice, setContactCreatedNotice] = useState<string | null>(null);
  const [showDuplicateCopies, setShowDuplicateCopies] = useState(false);
  const supportsAppleContacts = detectDesktopPlatform() !== "windows";

  const reqSeqRef = useRef(0);
  const lastScopeKeyRef = useRef<string>("");
  const analyzedScopeRef = useRef<string>("");
  const aiIndexRevision = useAIIndexRevision();
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const hasLocalPhotos = useMemo(
    () => items.some((i) => i.mediaKind === "photo" && !i.isCloudEvicted),
    [items],
  );

  const runAnalysis = useCallback(
    async (forceIndex = false) => {
      const seq = ++reqSeqRef.current;
      setAnalyzing(true);
      try {
        const res = await versoBridge.invoke("analyzeFolderPeople", {
          ruleID,
          relativeSubfolderPath,
          forceIndex,
        });
        if (seq !== reqSeqRef.current) return;
        setAnalysis(res);
      } catch (err: unknown) {
        if (seq !== reqSeqRef.current) return;
        onErrorRef.current(err instanceof Error ? err.message : String(err));
      } finally {
        if (seq === reqSeqRef.current) {
          setAnalyzing(false);
        }
      }
    },
    [relativeSubfolderPath, ruleID],
  );

  // Reset when folder scope changes
  useEffect(() => {
    const scopeKey = `${ruleID}::${relativeSubfolderPath ?? ""}`;
    if (lastScopeKeyRef.current !== scopeKey) {
      lastScopeKeyRef.current = scopeKey;
      reqSeqRef.current += 1;
      setAnalysis(null);
      setSelectedGroup(null);
      setCheckedIDs(new Set());
      setClusterNameInput("");
      setShowDuplicateCopies(false);
    }
  }, [ruleID, relativeSubfolderPath]);

  // Read already-indexed startup embeddings from local SQLite (forceIndex: false -> 0 ms Vision/CoreML during navigation)
  useEffect(() => {
    const scopeKey = `${ruleID}::${relativeSubfolderPath ?? ""}::${aiIndexRevision}`;
    // One automatic attempt per folder: a failure must not start again in a loop.
    if (!hasLocalPhotos || streamingMetadata || analyzedScopeRef.current === scopeKey) {
      return;
    }
    analyzedScopeRef.current = scopeKey;
    void runAnalysis(false);
  }, [
    aiIndexRevision,
    hasLocalPhotos,
    relativeSubfolderPath,
    ruleID,
    runAnalysis,
    streamingMetadata,
  ]);

  // Apple Contacts + existing folder people autocomplete when typing a cluster name
  useEffect(() => {
    const q = clusterNameInput.trim();
    if (!q) {
      setContactMatches([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void versoBridge
        .invoke("searchContacts", { query: q })
        .then((res) => {
          if (!cancelled) setContactMatches(res);
        })
        .catch(() => {
          if (!cancelled) setContactMatches([]);
        });
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [clusterNameInput]);

  const knownGroups = useMemo(() => {
    const map = new Map<string, FaceSuggestionDTO[]>();
    for (const s of analysis?.knownSuggestions ?? []) {
      const list = map.get(s.suggestedName) ?? [];
      list.push(s);
      map.set(s.suggestedName, list);
    }
    return Array.from(map.entries()).map(([personName, list]) => ({ personName, items: list }));
  }, [analysis]);

  const unknownClusters: UnknownFaceClusterDTO[] = useMemo(
    () => analysis?.unknownClusters ?? [],
    [analysis],
  );

  const combinedNameSuggestions = useMemo(() => {
    const q = clusterNameInput.trim().toLowerCase();
    const seen = new Set<string>();
    const out: string[] = [];
    for (const candidate of [...knownPeopleNames, ...contactMatches]) {
      const clean = candidate.trim();
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (seen.has(lower)) continue;
      if (!q || lower.includes(q)) {
        seen.add(lower);
        out.push(clean);
      }
    }
    return out.slice(0, 8);
  }, [clusterNameInput, contactMatches, knownPeopleNames]);

  const trimmedClusterName = clusterNameInput.trim();
  const hasExactClusterContact = useMemo(() => {
    const target = trimmedClusterName.toLowerCase();
    if (!target) return false;
    return contactMatches.some((c) => c.trim().toLowerCase() === target);
  }, [contactMatches, trimmedClusterName]);
  const showCreateClusterContactOption =
    supportsAppleContacts && trimmedClusterName.length >= 2 && !hasExactClusterContact;

  const selectKnownGroup = (personName: string, list: FaceSuggestionDTO[]) => {
    if (selectedGroup?.kind === "known" && selectedGroup.personName === personName) {
      setSelectedGroup(null);
      setShowDuplicateCopies(false);
      return;
    }
    setSelectedGroup({ kind: "known", personName });
    setCheckedIDs(new Set(list.map((i) => i.id)));
    setShowDuplicateCopies(false);
  };

  const selectUnknownCluster = (cluster: UnknownFaceClusterDTO) => {
    if (selectedGroup?.kind === "unknown" && selectedGroup.clusterID === cluster.clusterID) {
      setSelectedGroup(null);
      setShowDuplicateCopies(false);
      return;
    }
    setSelectedGroup({ kind: "unknown", clusterID: cluster.clusterID });
    setCheckedIDs(new Set(cluster.faces.map((f) => f.id)));
    setClusterNameInput("");
    setNameDropdownOpen(false);
    setShowDuplicateCopies(false);
  };

  const handleToggleFaceIDs = useCallback((ids: string[], shouldCheck: boolean) => {
    setCheckedIDs((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (shouldCheck) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }, []);

  const activeKnownGroup =
    selectedGroup?.kind === "known"
      ? (knownGroups.find((g) => g.personName === selectedGroup.personName) ?? null)
      : null;

  const activeUnknownCluster =
    selectedGroup?.kind === "unknown"
      ? (unknownClusters.find((c) => c.clusterID === selectedGroup.clusterID) ?? null)
      : null;

  const activeKnownTileGroups = useMemo(
    () =>
      activeKnownGroup
        ? buildFaceTileGroups<FaceTileEntry>(
            activeKnownGroup.items.map((s) => ({
              id: s.id,
              filePath: s.filePath,
              filename: s.filename,
              relativeFolder: s.relativeFolder,
              modifiedAtUnixMs: s.modifiedAtUnixMs,
              faceRegion: s.faceRegion,
              scorePct: s.confidence,
              visualDuplicateGroupID: s.visualDuplicateGroupID,
            })),
          )
        : [],
    [activeKnownGroup],
  );

  const activeKnownHiddenDupCount = useMemo(
    () => countHiddenDuplicateCopies(activeKnownTileGroups),
    [activeKnownTileGroups],
  );

  const activeUnknownTileGroups = useMemo(
    () =>
      activeUnknownCluster
        ? buildFaceTileGroups<FaceTileEntry>(
            activeUnknownCluster.faces.map((f) => ({
              id: f.id,
              filePath: f.filePath,
              filename: f.filename,
              relativeFolder: f.relativeFolder,
              modifiedAtUnixMs: f.modifiedAtUnixMs,
              faceRegion: f.faceRegion,
              scorePct: f.similarityPct,
              visualDuplicateGroupID: f.visualDuplicateGroupID,
            })),
          )
        : [],
    [activeUnknownCluster],
  );

  const activeUnknownHiddenDupCount = useMemo(
    () => countHiddenDuplicateCopies(activeUnknownTileGroups),
    [activeUnknownTileGroups],
  );

  const handleConfirmKnownGroup = async () => {
    if (!activeKnownGroup) return;
    const chosen = activeKnownGroup.items.filter((s) => checkedIDs.has(s.id));
    const unchecked = activeKnownGroup.items.filter((s) => !checkedIDs.has(s.id));
    if (chosen.length === 0) return;

    setBusy(true);
    try {
      const res = await versoBridge.invoke("approveFaceSuggestions", {
        approvals: chosen.map((s) => ({
          filePath: s.filePath,
          faceRegion: s.faceRegion,
        })),
      });
      const dismissKeys = unchecked.map((u) => u.dismissKey ?? "").filter(Boolean);
      if (dismissKeys.length > 0) {
        await versoBridge.invoke("dismissAISuggestions", { keys: dismissKeys, kind: "face" });
      }
      setSelectedGroup(null);
      onBatchApplied(
        res,
        language === "en"
          ? `Confirmed ${activeKnownGroup.personName} on ${res.updatedCount} photo(s).`
          : `${activeKnownGroup.personName} confirmé(e) sur ${res.updatedCount} photo(s).`,
      );
      await runAnalysis();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRejectKnownGroup = async () => {
    if (!activeKnownGroup) return;
    const targets = activeKnownGroup.items.filter((s) => checkedIDs.has(s.id));
    const keys = (targets.length > 0 ? targets : activeKnownGroup.items)
      .map((s) => s.dismissKey ?? "")
      .filter(Boolean);
    if (keys.length === 0) return;

    setBusy(true);
    try {
      await versoBridge.invoke("dismissAISuggestions", { keys, kind: "face" });
      setSelectedGroup(null);
      await runAnalysis();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAssignUnknownCluster = async (explicitName?: string) => {
    if (!activeUnknownCluster) return;
    const finalName = (explicitName ?? clusterNameInput).trim();
    if (!finalName) return;

    const chosen = activeUnknownCluster.faces.filter((f) => checkedIDs.has(f.id));
    if (chosen.length === 0) return;

    setBusy(true);
    try {
      const res = await versoBridge.invoke("approveFaceSuggestions", {
        approvals: chosen.map((f) => ({
          filePath: f.filePath,
          faceRegion: { ...f.faceRegion, name: finalName },
        })),
      });
      setSelectedGroup(null);
      setClusterNameInput("");
      onBatchApplied(
        res,
        language === "en"
          ? `Identified ${finalName} across ${res.updatedCount} photo(s).`
          : `${finalName} identifié(e) sur ${res.updatedCount} photo(s).`,
      );
      await runAnalysis();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDismissUnknownCluster = async () => {
    if (!activeUnknownCluster) return;
    const targets = activeUnknownCluster.faces.filter((f) => checkedIDs.has(f.id));
    const keys = (targets.length > 0 ? targets : activeUnknownCluster.faces)
      .map((f) => f.dismissKey)
      .filter(Boolean);
    if (keys.length === 0) return;

    setBusy(true);
    try {
      await versoBridge.invoke("dismissAISuggestions", { keys, kind: "face" });
      setSelectedGroup(null);
      await runAnalysis();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const totalPills = knownGroups.length + unknownClusters.length;

  // In compact mode (inside Photos Studio), never flash an indexing banner during subfolder navigation (prevents vertical layout jump)
  if (variant === "compact" && totalPills === 0 && !busy) {
    return null;
  }

  return (
    <section
      className={
        variant === "section"
          ? "grouped-tray overview-section people-cluster-card"
          : "people-cluster-banner"
      }
      data-no-window-drag="true"
    >
      <div className="people-cluster-header">
        <div className="people-cluster-title-row">
          <SfIcon name="sparkles" size={15} />
          <strong className="people-cluster-title">{t.peopleClustersHeading}</strong>
          <span className="people-cluster-privacy-pill">{t.peopleClustersLocalBadge}</span>
          {analyzing && <span className="form-row-hint">{t.peopleClustersIndexing}</span>}
        </div>
        <button
          type="button"
          className="btn btn-quiet studio-compact-btn"
          disabled={analyzing || busy || !hasLocalPhotos}
          onClick={() => void runAnalysis(true)}
        >
          {t.peopleClusterRescanButton}
        </button>
      </div>

      {!analyzing && totalPills === 0 ? (
        <p className="form-row-hint">{t.peopleClusterEmpty}</p>
      ) : totalPills > 0 ? (
        <div className="people-cluster-strip">
          {knownGroups.map((group) => {
            const tileGroups = buildFaceTileGroups(group.items);
            const lead = tileGroups[0]?.primary ?? group.items[0];
            if (!lead) return null;
            const uniqueCount = tileGroups.length;
            const hiddenCopies = group.items.length - uniqueCount;
            const isSelected =
              selectedGroup?.kind === "known" && selectedGroup.personName === group.personName;
            const thumb = buildThumbUrl(lead.filePath, 88, {
              mtime: lead.modifiedAtUnixMs,
              crop: formatCropParam(lead.faceRegion),
            });
            const pillTooltip =
              hiddenCopies > 0
                ? `${group.personName}: ${t.peopleClusterPillWithCopiesTooltip
                    .replace("{unique}", String(uniqueCount))
                    .replace("{total}", String(group.items.length))
                    .replace("{copies}", String(hiddenCopies))}`
                : group.personName;
            return (
              <button
                key={`known-${group.personName}`}
                type="button"
                className={`people-cluster-pill is-known ${isSelected ? "is-active" : ""}`}
                title={pillTooltip}
                onClick={() => selectKnownGroup(group.personName, group.items)}
              >
                <div className="people-cluster-avatar-wrap">
                  <img
                    src={thumb}
                    alt={group.personName}
                    loading="lazy"
                    decoding="async"
                    className="people-cluster-avatar"
                  />
                  <span className="people-cluster-badge">+{uniqueCount}</span>
                </div>
                <span className="people-cluster-label" title={group.personName}>
                  {group.personName} ?
                </span>
              </button>
            );
          })}

          {unknownClusters.map((cluster, index) => {
            const tileGroups = buildFaceTileGroups(cluster.faces);
            const lead = tileGroups[0]?.primary ?? cluster.faces[0];
            if (!lead) return null;
            const uniqueCount = tileGroups.length;
            const hiddenCopies = cluster.faces.length - uniqueCount;
            const isSelected =
              selectedGroup?.kind === "unknown" && selectedGroup.clusterID === cluster.clusterID;
            const thumb = buildThumbUrl(lead.filePath, 88, {
              mtime: lead.modifiedAtUnixMs,
              crop: formatCropParam(lead.faceRegion),
            });
            const pillTooltip =
              hiddenCopies > 0
                ? t.peopleClusterPillWithCopiesTooltip
                    .replace("{unique}", String(uniqueCount))
                    .replace("{total}", String(cluster.faces.length))
                    .replace("{copies}", String(hiddenCopies))
                : undefined;
            return (
              <button
                key={cluster.clusterID}
                type="button"
                className={`people-cluster-pill ${isSelected ? "is-active" : ""}`}
                title={pillTooltip}
                onClick={() => selectUnknownCluster(cluster)}
              >
                <div className="people-cluster-avatar-wrap">
                  <img
                    src={thumb}
                    alt={`#${index + 1}`}
                    loading="lazy"
                    decoding="async"
                    className="people-cluster-avatar"
                  />
                  <span className="people-cluster-badge">{uniqueCount}</span>
                </div>
                <span className="people-cluster-label">{t.peopleClusterWhoIsThis}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Inline Review Drawer for Known Person Matches ("Is this also Papa?") */}
      {activeKnownGroup && (
        <div className="people-cluster-drawer">
          <div className="people-cluster-drawer-top">
            <strong>
              {activeKnownGroup.personName} ? ({checkedIDs.size}/{activeKnownGroup.items.length})
            </strong>
            <div className="pane-actions">
              <button
                type="button"
                className="btn btn-quiet studio-compact-btn"
                onClick={() =>
                  setCheckedIDs(new Set(activeKnownGroup.items.map((item) => item.id)))
                }
              >
                {t.peopleClusterSelectAll}
              </button>
              <button
                type="button"
                className="btn btn-secondary studio-compact-btn"
                disabled={busy}
                onClick={() => void handleRejectKnownGroup()}
              >
                {t.peopleClusterNotPersonButton}
              </button>
              <button
                type="button"
                className="btn btn-primary studio-compact-btn"
                disabled={busy || checkedIDs.size === 0}
                onClick={() => void handleConfirmKnownGroup()}
              >
                {t.peopleClusterConfirmButton} « {activeKnownGroup.personName} » ({checkedIDs.size})
              </button>
            </div>
          </div>

          {renderDuplicateNotice(
            activeKnownHiddenDupCount,
            activeKnownGroup.items.length,
            showDuplicateCopies,
            () => setShowDuplicateCopies((prev) => !prev),
            t,
          )}

          <FaceTileStrip
            groups={activeKnownTileGroups}
            showDuplicateCopies={showDuplicateCopies}
            checkedIDs={checkedIDs}
            onToggleIDs={handleToggleFaceIDs}
            onExpandDuplicates={() => setShowDuplicateCopies(true)}
            onQuickLook={onQuickLook}
            t={t}
          />
        </div>
      )}

      {/* Inline Review & Batch Naming Drawer for Unknown Person Cluster */}
      {activeUnknownCluster && (
        <div className="people-cluster-drawer">
          <div className="people-cluster-drawer-top">
            <div className="people-cluster-input-wrap">
              <input
                type="text"
                className="input-field people-cluster-name-input"
                placeholder={t.peopleClusterNamePlaceholder}
                value={clusterNameInput}
                autoFocus
                onFocus={() => setNameDropdownOpen(true)}
                onBlur={() => window.setTimeout(() => setNameDropdownOpen(false), 140)}
                onChange={(e) => {
                  setClusterNameInput(e.target.value);
                  setContactCreatedNotice(null);
                  setNameDropdownOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && clusterNameInput.trim() && checkedIDs.size > 0) {
                    e.preventDefault();
                    void handleAssignUnknownCluster();
                  } else if (e.key === "Escape") {
                    setSelectedGroup(null);
                  }
                }}
              />
              {nameDropdownOpen &&
                (combinedNameSuggestions.length > 0 || showCreateClusterContactOption) && (
                  <div className="people-cluster-autocomplete" role="listbox">
                    {combinedNameSuggestions.map((candidate) => (
                      <button
                        key={candidate}
                        type="button"
                        className="people-cluster-autocomplete-item"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setClusterNameInput(candidate);
                          setContactCreatedNotice(null);
                          setNameDropdownOpen(false);
                        }}
                      >
                        <SfIcon name="person.crop.circle" size={14} />
                        <span>{candidate}</span>
                      </button>
                    ))}
                    {showCreateClusterContactOption && (
                      <button
                        type="button"
                        className="people-cluster-autocomplete-item create-contact-option"
                        data-testid="cluster-create-contact-btn"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setNameDropdownOpen(false);
                          setCreatingContactOpen(true);
                        }}
                      >
                        <SfIcon name="person.crop.circle" size={14} />
                        <span>
                          + {t.createContactButtonLabel.replace("{name}", trimmedClusterName)}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              {contactCreatedNotice && (
                <div className="create-contact-inline-notice" role="status">
                  ✓ {contactCreatedNotice}
                </div>
              )}
            </div>

            <div className="pane-actions">
              <button
                type="button"
                className="btn btn-quiet studio-compact-btn"
                onClick={() => setCheckedIDs(new Set(activeUnknownCluster.faces.map((f) => f.id)))}
              >
                {t.peopleClusterSelectAll}
              </button>
              <button
                type="button"
                className="btn btn-secondary studio-compact-btn"
                disabled={busy}
                onClick={() => void handleDismissUnknownCluster()}
              >
                {t.peopleClusterDismissGroupButton}
              </button>
              <button
                type="button"
                className="btn btn-primary studio-compact-btn"
                disabled={busy || !clusterNameInput.trim() || checkedIDs.size === 0}
                onClick={() => void handleAssignUnknownCluster()}
              >
                {t.peopleClusterAssignButton} ({checkedIDs.size})
              </button>
            </div>
          </div>

          {renderDuplicateNotice(
            activeUnknownHiddenDupCount,
            activeUnknownCluster.faces.length,
            showDuplicateCopies,
            () => setShowDuplicateCopies((prev) => !prev),
            t,
          )}

          <FaceTileStrip
            groups={activeUnknownTileGroups}
            showDuplicateCopies={showDuplicateCopies}
            checkedIDs={checkedIDs}
            onToggleIDs={handleToggleFaceIDs}
            onExpandDuplicates={() => setShowDuplicateCopies(true)}
            onQuickLook={onQuickLook}
            t={t}
          />
        </div>
      )}

      {creatingContactOpen &&
        activeUnknownCluster &&
        (() => {
          const contactLead = activeUnknownTileGroups[0]?.primary ?? activeUnknownCluster.faces[0];
          return (
            <CreateContactModal
              initialName={trimmedClusterName}
              photoFilePath={contactLead?.filePath ?? null}
              photoMtimeMs={contactLead?.modifiedAtUnixMs}
              faceCrop={
                contactLead
                  ? {
                      x: contactLead.faceRegion.x,
                      y: contactLead.faceRegion.y,
                      width: contactLead.faceRegion.width,
                      height: contactLead.faceRegion.height,
                    }
                  : null
              }
              language={language}
              t={t}
              onCreated={(res) => {
                setCreatingContactOpen(false);
                setClusterNameInput(res.displayName);
                setContactMatches((prev) =>
                  prev.some((c) => c.toLowerCase() === res.displayName.toLowerCase())
                    ? prev
                    : [res.displayName, ...prev],
                );
                setContactCreatedNotice(
                  (res.alreadyExists
                    ? t.createContactExistsNotice
                    : t.createContactCreatedNotice
                  ).replace("{name}", res.displayName),
                );
              }}
              onClose={() => setCreatingContactOpen(false)}
            />
          );
        })()}
    </section>
  );
}
