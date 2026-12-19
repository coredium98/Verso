import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { versoBridge } from "../bridge/client";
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
import { detectDesktopPlatform } from "../utils/platform";
import { buildThumbUrl } from "../utils/thumbUrl";
import { CreateContactModal } from "./CreateContactModal";
import { SfIcon } from "./SfIcons";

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
  const supportsAppleContacts = detectDesktopPlatform() !== "windows";

  const reqSeqRef = useRef(0);
  const lastScopeKeyRef = useRef<string>("");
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
    }
  }, [ruleID, relativeSubfolderPath]);

  // Read already-indexed startup embeddings from local SQLite (forceIndex: false -> 0 ms Vision/CoreML during navigation)
  useEffect(() => {
    if (!hasLocalPhotos || streamingMetadata || analysis !== null || analyzing) {
      return;
    }
    void runAnalysis(false);
  }, [analysis, analyzing, hasLocalPhotos, runAnalysis, streamingMetadata]);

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
      return;
    }
    setSelectedGroup({ kind: "known", personName });
    setCheckedIDs(new Set(list.map((i) => i.id)));
  };

  const selectUnknownCluster = (cluster: UnknownFaceClusterDTO) => {
    if (selectedGroup?.kind === "unknown" && selectedGroup.clusterID === cluster.clusterID) {
      setSelectedGroup(null);
      return;
    }
    setSelectedGroup({ kind: "unknown", clusterID: cluster.clusterID });
    setCheckedIDs(new Set(cluster.faces.map((f) => f.id)));
    setClusterNameInput("");
    setNameDropdownOpen(false);
  };

  const activeKnownGroup =
    selectedGroup?.kind === "known"
      ? (knownGroups.find((g) => g.personName === selectedGroup.personName) ?? null)
      : null;

  const activeUnknownCluster =
    selectedGroup?.kind === "unknown"
      ? (unknownClusters.find((c) => c.clusterID === selectedGroup.clusterID) ?? null)
      : null;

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
            const lead = group.items[0];
            if (!lead) return null;
            const isSelected =
              selectedGroup?.kind === "known" && selectedGroup.personName === group.personName;
            const thumb = buildThumbUrl(lead.filePath, 88, {
              mtime: lead.modifiedAtUnixMs,
              crop: formatCropParam(lead.faceRegion),
            });
            return (
              <button
                key={`known-${group.personName}`}
                type="button"
                className={`people-cluster-pill is-known ${isSelected ? "is-active" : ""}`}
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
                  <span className="people-cluster-badge">+{group.items.length}</span>
                </div>
                <span className="people-cluster-label" title={group.personName}>
                  {group.personName} ?
                </span>
              </button>
            );
          })}

          {unknownClusters.map((cluster, index) => {
            const lead = cluster.faces[0];
            if (!lead) return null;
            const isSelected =
              selectedGroup?.kind === "unknown" && selectedGroup.clusterID === cluster.clusterID;
            const thumb = buildThumbUrl(lead.filePath, 88, {
              mtime: lead.modifiedAtUnixMs,
              crop: formatCropParam(lead.faceRegion),
            });
            return (
              <button
                key={cluster.clusterID}
                type="button"
                className={`people-cluster-pill ${isSelected ? "is-active" : ""}`}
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
                  <span className="people-cluster-badge">{cluster.faces.length}</span>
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

          <div className="overview-suggestion-strip">
            {activeKnownGroup.items.map((s) => {
              const checked = checkedIDs.has(s.id);
              const cropUrl = buildThumbUrl(s.filePath, 96, {
                mtime: s.modifiedAtUnixMs,
                crop: formatCropParam(s.faceRegion),
              });
              return (
                <label
                  key={s.id}
                  className={`overview-suggestion-tile ${checked ? "is-checked" : ""}`}
                  onDoubleClick={() => onQuickLook(s.filePath)}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      setCheckedIDs((prev) => {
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

          <div className="overview-suggestion-strip">
            {activeUnknownCluster.faces.map((f) => {
              const checked = checkedIDs.has(f.id);
              const cropUrl = buildThumbUrl(f.filePath, 96, {
                mtime: f.modifiedAtUnixMs,
                crop: formatCropParam(f.faceRegion),
              });
              return (
                <label
                  key={f.id}
                  className={`overview-suggestion-tile ${checked ? "is-checked" : ""}`}
                  onDoubleClick={() => onQuickLook(f.filePath)}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      setCheckedIDs((prev) => {
                        const next = new Set(prev);
                        if (next.has(f.id)) next.delete(f.id);
                        else next.add(f.id);
                        return next;
                      });
                    }}
                  />
                  <img
                    src={cropUrl}
                    alt={f.filename}
                    loading="lazy"
                    decoding="async"
                    className="overview-suggestion-face"
                  />
                  <span className="overview-suggestion-meta" title={f.filename}>
                    {f.similarityPct}%
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {creatingContactOpen && activeUnknownCluster && (
        <CreateContactModal
          initialName={trimmedClusterName}
          photoFilePath={activeUnknownCluster.faces[0]?.filePath ?? null}
          photoMtimeMs={activeUnknownCluster.faces[0]?.modifiedAtUnixMs}
          faceCrop={
            activeUnknownCluster.faces[0]
              ? {
                  x: activeUnknownCluster.faces[0].faceRegion.x,
                  y: activeUnknownCluster.faces[0].faceRegion.y,
                  width: activeUnknownCluster.faces[0].faceRegion.width,
                  height: activeUnknownCluster.faces[0].faceRegion.height,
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
      )}
    </section>
  );
}
