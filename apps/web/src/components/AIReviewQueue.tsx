import { useEffect, useMemo, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { TranslationCatalog } from "../i18n/types";
import type {
  ApplyMetadataBatchResultDTO,
  FaceSuggestionDTO,
  MediaMetadataDTO,
  PhotoScanInsightDTO,
  UILanguage,
} from "../types/domain";
import {
  composeLocalPhotoCaption,
  predictBatchEventGroups,
  predictBatchRollPlaceGroups,
  type BatchEventDateGroup,
  type BatchRollPlaceGroup,
  type LocalCaptionSuggestion,
} from "../utils/aiPredictions";
import { buildThumbUrl } from "../utils/thumbUrl";
import { SfIcon } from "./SfIcons";

const SAFE_CONFIDENCE_THRESHOLD = 88;

interface AIReviewQueueProps {
  ruleID: string;
  relativeSubfolderPath: string | null;
  items: MediaMetadataDTO[];
  scanInsights: Record<string, PhotoScanInsightDTO>;
  streamingMetadata: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  onQuickLook: (filePath: string) => void;
  onBatchApplied: (res: ApplyMetadataBatchResultDTO, notice: string) => void;
  onReloadNeeded: () => Promise<void> | void;
  onInsightsMutated: (
    updater: (prev: Record<string, PhotoScanInsightDTO>) => Record<string, PhotoScanInsightDTO>,
  ) => void;
  onError: (message: string) => void;
}

interface CaptionQueueEntry {
  filePath: string;
  filename: string;
  modifiedAtUnixMs?: number;
  caption: string;
  confidence: number;
  isVersoNote: boolean;
  dismissKey: string;
  dismissKind: "ocr_story" | "ai_caption";
}

interface RotationGroup {
  degrees: number;
  items: MediaMetadataDTO[];
}

function isDerivedCopyFilename(filename: string): boolean {
  const lower = filename.toLowerCase();
  return lower.includes("_restored") || lower.includes("_crop_");
}

function castLabelFor(cast: string, t: TranslationCatalog): string {
  switch (cast) {
    case "warm_yellow":
      return t.restoreCastWarmYellow;
    case "magenta":
      return t.restoreCastMagenta;
    case "faded":
      return t.restoreCastFaded;
    default:
      return t.restoreCastNeutral;
  }
}

export function AIReviewQueue({
  ruleID,
  relativeSubfolderPath,
  items,
  scanInsights,
  streamingMetadata,
  language,
  t,
  onQuickLook,
  onBatchApplied,
  onReloadNeeded,
  onInsightsMutated,
  onError,
}: AIReviewQueueProps) {
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(new Set());
  const [highConfFaces, setHighConfFaces] = useState<FaceSuggestionDTO[]>([]);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [restoreProgress, setRestoreProgress] = useState<{ done: number; total: number } | null>(
    null,
  );

  // Reset local scope dismissals and fetch read-only cached high-confidence face suggestions
  useEffect(() => {
    setHighConfFaces([]);
    const hasLocalPhotos = items.some((i) => i.mediaKind === "photo" && !i.isCloudEvicted);
    if (!hasLocalPhotos || streamingMetadata) return;

    let cancelled = false;
    void versoBridge
      .invoke("analyzeFolderPeople", {
        ruleID,
        relativeSubfolderPath,
        forceIndex: false,
      })
      .then((res) => {
        if (!cancelled) {
          setHighConfFaces(
            res.knownSuggestions.filter((s) => s.confidence >= SAFE_CONFIDENCE_THRESHOLD),
          );
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [items, relativeSubfolderPath, ruleID, streamingMetadata]);

  const eventDateGroups = useMemo(
    () => predictBatchEventGroups(items, scanInsights, dismissedKeys, language),
    [dismissedKeys, items, language, scanInsights],
  );

  const rollPlaceGroups = useMemo(
    () => predictBatchRollPlaceGroups(items, dismissedKeys, language),
    [dismissedKeys, items, language],
  );

  const captionEntries = useMemo<CaptionQueueEntry[]>(() => {
    const out: CaptionQueueEntry[] = [];
    for (const item of items) {
      if (item.mediaKind !== "photo" || item.isCloudEvicted) continue;
      if (item.caption && item.caption.trim().length > 0) continue;
      const ins = scanInsights[item.filePath];

      if (ins?.suggestedStoryText && !dismissedKeys.has(`ocr_story:${item.filePath}`)) {
        out.push({
          filePath: item.filePath,
          filename: item.filename,
          modifiedAtUnixMs: item.modifiedAtUnixMs,
          caption: ins.suggestedStoryText,
          confidence: 92,
          isVersoNote: true,
          dismissKey: `ocr_story:${item.filePath}`,
          dismissKind: "ocr_story",
        });
        continue;
      }

      const composed: LocalCaptionSuggestion | null = composeLocalPhotoCaption(
        item,
        ins,
        language,
        dismissedKeys,
      );
      if (composed) {
        out.push({
          filePath: item.filePath,
          filename: item.filename,
          modifiedAtUnixMs: item.modifiedAtUnixMs,
          caption: composed.caption,
          confidence: composed.confidence,
          isVersoNote: false,
          dismissKey: composed.dismissKey,
          dismissKind: "ai_caption",
        });
      }
    }
    return out;
  }, [dismissedKeys, items, language, scanInsights]);

  const rotationGroups = useMemo<RotationGroup[]>(() => {
    const byDeg = new Map<number, MediaMetadataDTO[]>();
    for (const item of items) {
      if (item.mediaKind !== "photo" || item.isCloudEvicted) continue;
      if (dismissedKeys.has(`rotation:${item.filePath}`)) continue;
      const deg = scanInsights[item.filePath]?.suggestedRotationDeg ?? 0;
      if (deg === 90 || deg === 180 || deg === 270) {
        const list = byDeg.get(deg) ?? [];
        list.push(item);
        byDeg.set(deg, list);
      }
    }
    return Array.from(byDeg.entries())
      .map(([degrees, groupItems]) => ({ degrees, items: groupItems }))
      .sort((a, b) => b.items.length - a.items.length);
  }, [dismissedKeys, items, scanInsights]);

  const vintageCastItems = useMemo(() => {
    const out: Array<{ item: MediaMetadataDTO; cast: string }> = [];
    for (const item of items) {
      if (item.mediaKind !== "photo" || item.isCloudEvicted) continue;
      if (isDerivedCopyFilename(item.filename)) continue;
      if (dismissedKeys.has(`color_cast:${item.filePath}`)) continue;
      const cast = scanInsights[item.filePath]?.detectedColorCast;
      if (cast === "warm_yellow" || cast === "magenta" || cast === "faded") {
        out.push({ item, cast });
      }
    }
    return out;
  }, [dismissedKeys, items, scanInsights]);

  // High-confidence items eligible for single-click "Approve all high-confidence (>= 88%)"
  const safeEventGroups = useMemo(
    () => eventDateGroups.filter((g) => g.confidence >= SAFE_CONFIDENCE_THRESHOLD),
    [eventDateGroups],
  );
  const safePlaceGroups = useMemo(
    () => rollPlaceGroups.filter((g) => g.confidence >= SAFE_CONFIDENCE_THRESHOLD),
    [rollPlaceGroups],
  );
  const safeVersoCaptions = useMemo(
    () => captionEntries.filter((c) => c.isVersoNote && c.confidence >= SAFE_CONFIDENCE_THRESHOLD),
    [captionEntries],
  );
  const safeTotalCount =
    highConfFaces.length +
    safeEventGroups.reduce((acc, g) => acc + g.filePaths.length, 0) +
    safePlaceGroups.reduce((acc, g) => acc + g.filePaths.length, 0) +
    safeVersoCaptions.length;

  const hasAnySuggestion =
    eventDateGroups.length > 0 ||
    rollPlaceGroups.length > 0 ||
    captionEntries.length > 0 ||
    rotationGroups.length > 0 ||
    vintageCastItems.length > 0 ||
    highConfFaces.length > 0;

  if (!hasAnySuggestion) {
    return null;
  }

  const dismissKeysLocallyAndPersist = async (keys: string[], kind: string) => {
    setDismissedKeys((prev) => {
      const next = new Set(prev);
      for (const k of keys) next.add(k);
      return next;
    });
    await versoBridge.invoke("dismissAISuggestions", { keys, kind }).catch(() => {});
  };

  const handleApplyEventGroup = async (group: BatchEventDateGroup) => {
    setBusyAction(group.groupID);
    try {
      const res = await versoBridge.invoke("applyMetadataBatch", {
        filePaths: group.filePaths,
        patch: {
          exifDateString: group.exifDateString,
          iptcDateString: group.iptcDateString,
        },
      });
      if (res.firstError && res.updatedCount === 0) {
        onError(res.firstError);
        return;
      }
      onBatchApplied(
        res,
        language === "en"
          ? `Applied "${group.displayLabel}" to ${res.updatedCount} photo(s).`
          : `Date « ${group.displayLabel} » appliquée sur ${res.updatedCount} photo(s).`,
      );
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyPlaceGroup = async (group: BatchRollPlaceGroup) => {
    setBusyAction(group.groupID);
    try {
      const res = await versoBridge.invoke("applyMetadataBatch", {
        filePaths: group.filePaths,
        patch: group.patch,
      });
      if (res.firstError && res.updatedCount === 0) {
        onError(res.firstError);
        return;
      }
      onBatchApplied(
        res,
        language === "en"
          ? `Applied "${group.placeLabel}" to ${res.updatedCount} photo(s).`
          : `Lieu « ${group.placeLabel} » appliqué sur ${res.updatedCount} photo(s).`,
      );
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyAllCaptions = async (entries: CaptionQueueEntry[]) => {
    if (entries.length === 0) return;
    setBusyAction("captions");
    try {
      let updatedCount = 0;
      let failedCount = 0;
      let canUndoMetadata = false;
      const allUpdated: MediaMetadataDTO[] = [];
      let firstError: string | null | undefined = null;

      for (const entry of entries) {
        const res = await versoBridge.invoke("applyMetadataBatch", {
          filePaths: [entry.filePath],
          patch: { caption: entry.caption },
        });
        updatedCount += res.updatedCount;
        failedCount += res.failedCount;
        canUndoMetadata = canUndoMetadata || res.canUndoMetadata;
        if (res.updatedItems) allUpdated.push(...res.updatedItems);
        if (!firstError && res.firstError) firstError = res.firstError;
      }

      if (updatedCount === 0 && firstError) {
        onError(firstError);
        return;
      }
      onBatchApplied(
        {
          updatedCount,
          failedCount,
          firstError,
          canUndoMetadata,
          updatedItems: allUpdated,
        },
        language === "en"
          ? `Saved captions on ${updatedCount} photo(s).`
          : `Légendes enregistrées sur ${updatedCount} photo(s).`,
      );
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRotateGroup = async (group: RotationGroup) => {
    setBusyAction(`rot:${group.degrees}`);
    try {
      const paths = group.items.map((i) => i.filePath);
      const res = await versoBridge.invoke("rotateMediaLossless", {
        filePaths: paths,
        degreesClockwise: group.degrees,
      });
      if (res.firstError && res.updatedCount === 0) {
        onError(res.firstError);
        return;
      }
      onInsightsMutated((prev) => {
        const next = { ...prev };
        for (const p of paths) {
          if (next[p]) {
            next[p] = { ...next[p], suggestedRotationDeg: 0 };
          }
        }
        return next;
      });
      onBatchApplied(
        res,
        language === "en"
          ? `Rotated ${res.updatedCount} photo(s) losslessly (${group.degrees}°).`
          : `${res.updatedCount} photo(s) pivotée(s) sans perte (${group.degrees}°).`,
      );
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreVintageBatch = async () => {
    if (vintageCastItems.length === 0) return;
    setBusyAction("restore");
    setRestoreProgress({ done: 0, total: vintageCastItems.length });
    try {
      let createdCount = 0;
      const handledKeys: string[] = [];
      for (let i = 0; i < vintageCastItems.length; i += 1) {
        const entry = vintageCastItems[i];
        await versoBridge.invoke("saveRestoredPhotoCopy", {
          filePath: entry.item.filePath,
          strength: 0.75,
        });
        createdCount += 1;
        handledKeys.push(`color_cast:${entry.item.filePath}`);
        setRestoreProgress({ done: i + 1, total: vintageCastItems.length });
      }
      if (handledKeys.length > 0) {
        await dismissKeysLocallyAndPersist(handledKeys, "color_cast");
      }
      onBatchApplied(
        {
          updatedCount: createdCount,
          failedCount: 0,
          canUndoMetadata: false,
          updatedItems: [],
        },
        t.aiQueueRestoredBatchNotice.replace("{count}", String(createdCount)),
      );
      await onReloadNeeded();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setRestoreProgress(null);
      setBusyAction(null);
    }
  };

  const handleApproveAllSafe = async () => {
    if (safeTotalCount === 0) return;
    setBusyAction("safeAll");
    try {
      let totalUpdated = 0;
      let canUndo = false;
      const allUpdatedItems: MediaMetadataDTO[] = [];
      let firstError: string | null | undefined = null;

      if (highConfFaces.length > 0) {
        const faceRes = await versoBridge.invoke("approveFaceSuggestions", {
          approvals: highConfFaces.map((s) => ({
            filePath: s.filePath,
            faceRegion: { ...s.faceRegion, name: s.suggestedName },
          })),
        });
        totalUpdated += faceRes.updatedCount;
        canUndo = canUndo || faceRes.canUndoMetadata;
        if (faceRes.updatedItems) allUpdatedItems.push(...faceRes.updatedItems);
        if (!firstError && faceRes.firstError) firstError = faceRes.firstError;
        setHighConfFaces([]);
      }

      for (const group of safeEventGroups) {
        const dateRes = await versoBridge.invoke("applyMetadataBatch", {
          filePaths: group.filePaths,
          patch: {
            exifDateString: group.exifDateString,
            iptcDateString: group.iptcDateString,
          },
        });
        totalUpdated += dateRes.updatedCount;
        canUndo = canUndo || dateRes.canUndoMetadata;
        if (dateRes.updatedItems) allUpdatedItems.push(...dateRes.updatedItems);
        if (!firstError && dateRes.firstError) firstError = dateRes.firstError;
      }

      for (const group of safePlaceGroups) {
        const placeRes = await versoBridge.invoke("applyMetadataBatch", {
          filePaths: group.filePaths,
          patch: group.patch,
        });
        totalUpdated += placeRes.updatedCount;
        canUndo = canUndo || placeRes.canUndoMetadata;
        if (placeRes.updatedItems) allUpdatedItems.push(...placeRes.updatedItems);
        if (!firstError && placeRes.firstError) firstError = placeRes.firstError;
      }

      for (const cap of safeVersoCaptions) {
        const capRes = await versoBridge.invoke("applyMetadataBatch", {
          filePaths: [cap.filePath],
          patch: { caption: cap.caption },
        });
        totalUpdated += capRes.updatedCount;
        canUndo = canUndo || capRes.canUndoMetadata;
        if (capRes.updatedItems) allUpdatedItems.push(...capRes.updatedItems);
        if (!firstError && capRes.firstError) firstError = capRes.firstError;
      }

      if (totalUpdated === 0 && firstError) {
        onError(firstError);
        return;
      }

      onBatchApplied(
        {
          updatedCount: totalUpdated,
          failedCount: 0,
          firstError,
          canUndoMetadata: canUndo,
          updatedItems: allUpdatedItems,
        },
        t.aiQueueSafeAppliedNotice.replace("{count}", String(totalUpdated)),
      );
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section
      className="grouped-tray overview-section ai-queue-section"
      data-testid="ai-review-queue"
    >
      <div className="ai-queue-header">
        <div className="ai-queue-heading-block">
          <h3 className="studio-card-title overview-heading-with-icon">
            <SfIcon name="sparkles" size={16} />
            <span>{t.aiQueueHeading}</span>
          </h3>
          <span className="form-row-hint">{t.aiQueueSubtitle}</span>
        </div>
        {safeTotalCount > 0 && (
          <button
            type="button"
            className="btn btn-primary"
            data-testid="ai-queue-approve-all-safe-btn"
            disabled={busyAction !== null}
            onClick={() => void handleApproveAllSafe()}
          >
            <SfIcon name="sparkles" size={13} />
            <span>
              {busyAction === "safeAll"
                ? t.aiQueueApplyingLabel
                : t.aiQueueApproveAllSafeButton.replace("{count}", String(safeTotalCount))}
            </span>
          </button>
        )}
      </div>

      <div className="ai-queue-grid">
        {/* 1. Predicted Events & Dates */}
        {eventDateGroups.length > 0 && (
          <div className="ai-queue-bucket" data-testid="ai-queue-events-bucket">
            <div className="ai-queue-bucket-title">
              <SfIcon name="calendar" size={14} />
              <span>
                {t.aiQueueSectionEventsDates} ({eventDateGroups.length})
              </span>
            </div>
            <div className="ai-queue-cards">
              {eventDateGroups.slice(0, 6).map((group) => (
                <div key={group.groupID} className="ai-queue-card">
                  <div className="ai-queue-card-top">
                    <div className="ai-queue-thumbs">
                      {group.sampleItems.map((m) => (
                        <button
                          key={m.filePath}
                          type="button"
                          className="ai-queue-thumb-btn"
                          title={m.filename}
                          onClick={() => onQuickLook(m.filePath)}
                        >
                          <img
                            src={buildThumbUrl(m.filePath, 72, { mtime: m.modifiedAtUnixMs })}
                            alt={m.filename}
                            loading="lazy"
                            className="ai-queue-thumb"
                          />
                        </button>
                      ))}
                    </div>
                    <div className="ai-queue-card-copy">
                      <div className="ai-queue-card-headline">
                        <strong title={group.title}>{group.title}</strong>
                        <span className="ai-queue-confidence-pill">{group.confidence}%</span>
                      </div>
                      <span className="ai-queue-card-value">{group.displayLabel}</span>
                      <span className="form-row-hint">{group.reason}</span>
                    </div>
                  </div>
                  <div className="ai-queue-card-actions">
                    <button
                      type="button"
                      className="btn btn-secondary studio-compact-btn"
                      data-testid={`apply-event-group-${group.displayLabel}`}
                      disabled={busyAction !== null}
                      onClick={() => void handleApplyEventGroup(group)}
                    >
                      {t.aiQueueApplyBatchButton.replace("{count}", String(group.filePaths.length))}
                    </button>
                    <button
                      type="button"
                      className="btn btn-quiet studio-compact-btn"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void dismissKeysLocallyAndPersist(
                          group.dismissKeys,
                          group.source === "ocr" ? "ocr_date" : "pred_date",
                        )
                      }
                    >
                      {t.suggestionDismissAction}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 2. Shared Film-Roll Places */}
        {rollPlaceGroups.length > 0 && (
          <div className="ai-queue-bucket" data-testid="ai-queue-places-bucket">
            <div className="ai-queue-bucket-title">
              <SfIcon name="mappin.and.ellipse" size={14} />
              <span>
                {t.aiQueueSectionRollPlaces} ({rollPlaceGroups.length})
              </span>
            </div>
            <div className="ai-queue-cards">
              {rollPlaceGroups.slice(0, 4).map((group) => (
                <div key={group.groupID} className="ai-queue-card">
                  <div className="ai-queue-card-top">
                    <div className="ai-queue-thumbs">
                      {group.sampleItems.map((m) => (
                        <button
                          key={m.filePath}
                          type="button"
                          className="ai-queue-thumb-btn"
                          title={m.filename}
                          onClick={() => onQuickLook(m.filePath)}
                        >
                          <img
                            src={buildThumbUrl(m.filePath, 72, { mtime: m.modifiedAtUnixMs })}
                            alt={m.filename}
                            loading="lazy"
                            className="ai-queue-thumb"
                          />
                        </button>
                      ))}
                    </div>
                    <div className="ai-queue-card-copy">
                      <div className="ai-queue-card-headline">
                        <strong title={group.title}>{group.placeLabel}</strong>
                        <span className="ai-queue-confidence-pill">{group.confidence}%</span>
                      </div>
                      <span className="form-row-hint">{group.reason}</span>
                    </div>
                  </div>
                  <div className="ai-queue-card-actions">
                    <button
                      type="button"
                      className="btn btn-secondary studio-compact-btn"
                      disabled={busyAction !== null}
                      onClick={() => void handleApplyPlaceGroup(group)}
                    >
                      {t.aiQueueApplyBatchButton.replace("{count}", String(group.filePaths.length))}
                    </button>
                    <button
                      type="button"
                      className="btn btn-quiet studio-compact-btn"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void dismissKeysLocallyAndPersist(group.dismissKeys, "pred_place")
                      }
                    >
                      {t.suggestionDismissAction}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 3. Local Bilingual Captions & Paired Verso Notes */}
        {captionEntries.length > 0 && (
          <div className="ai-queue-bucket" data-testid="ai-queue-captions-bucket">
            <div className="ai-queue-bucket-title">
              <SfIcon name="sparkles" size={14} />
              <span>
                {t.aiQueueSectionCaptions} ({captionEntries.length})
              </span>
            </div>
            <div className="ai-queue-card">
              <div className="ai-queue-caption-list">
                {captionEntries.slice(0, 4).map((entry) => (
                  <div key={entry.filePath} className="ai-queue-caption-row">
                    <button
                      type="button"
                      className="ai-queue-thumb-btn"
                      title={entry.filename}
                      onClick={() => onQuickLook(entry.filePath)}
                    >
                      <img
                        src={buildThumbUrl(entry.filePath, 64, { mtime: entry.modifiedAtUnixMs })}
                        alt={entry.filename}
                        loading="lazy"
                        className="ai-queue-thumb"
                      />
                    </button>
                    <div className="ai-queue-card-copy">
                      <strong className="ai-queue-caption-text">« {entry.caption} »</strong>
                      <span className="form-row-hint">{entry.filename}</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="ai-queue-card-actions">
                <button
                  type="button"
                  className="btn btn-secondary studio-compact-btn"
                  data-testid="ai-queue-apply-captions-btn"
                  disabled={busyAction !== null}
                  onClick={() => void handleApplyAllCaptions(captionEntries)}
                >
                  {busyAction === "captions"
                    ? t.aiQueueApplyingLabel
                    : t.aiQueueApplyBatchButton.replace("{count}", String(captionEntries.length))}
                </button>
                <button
                  type="button"
                  className="btn btn-quiet studio-compact-btn"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void dismissKeysLocallyAndPersist(
                      captionEntries.map((c) => c.dismissKey),
                      "ai_caption",
                    )
                  }
                >
                  {t.suggestionDismissAction}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 4. Lossless Orientation Hygiene */}
        {rotationGroups.length > 0 && (
          <div className="ai-queue-bucket" data-testid="ai-queue-rotations-bucket">
            <div className="ai-queue-bucket-title">
              <SfIcon name="sparkles" size={14} />
              <span>{t.aiQueueSectionRotations}</span>
            </div>
            <div className="ai-queue-cards">
              {rotationGroups.map((group) => (
                <div key={group.degrees} className="ai-queue-card">
                  <div className="ai-queue-card-top">
                    <div className="ai-queue-thumbs">
                      {group.items.slice(0, 4).map((m) => (
                        <button
                          key={m.filePath}
                          type="button"
                          className="ai-queue-thumb-btn"
                          title={m.filename}
                          onClick={() => onQuickLook(m.filePath)}
                        >
                          <img
                            src={buildThumbUrl(m.filePath, 72, { mtime: m.modifiedAtUnixMs })}
                            alt={m.filename}
                            loading="lazy"
                            className="ai-queue-thumb"
                          />
                        </button>
                      ))}
                    </div>
                    <div className="ai-queue-card-copy">
                      <strong>
                        {t.suggestionRotationLabel} {group.degrees}°
                      </strong>
                      <span className="form-row-hint">{group.items.length} photo(s)</span>
                    </div>
                  </div>
                  <div className="ai-queue-card-actions">
                    <button
                      type="button"
                      className="btn btn-secondary studio-compact-btn"
                      data-testid={`ai-queue-rotate-${group.degrees}-btn`}
                      disabled={busyAction !== null}
                      onClick={() => void handleRotateGroup(group)}
                    >
                      {t.aiQueueRotateBatchButton
                        .replace("{deg}", String(group.degrees))
                        .replace("{count}", String(group.items.length))}
                    </button>
                    <button
                      type="button"
                      className="btn btn-quiet studio-compact-btn"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void dismissKeysLocallyAndPersist(
                          group.items.map((i) => `rotation:${i.filePath}`),
                          "rotation",
                        )
                      }
                    >
                      {t.suggestionDismissAction}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5. Vintage Color Cast Restoration Hygiene (Non-Destructive Copies) */}
        {vintageCastItems.length > 0 && (
          <div className="ai-queue-bucket" data-testid="ai-queue-color-cast-bucket">
            <div className="ai-queue-bucket-title">
              <SfIcon name="sparkles" size={14} />
              <span>
                {t.aiQueueSectionColorCast} ({vintageCastItems.length})
              </span>
            </div>
            <div className="ai-queue-card">
              <div className="ai-queue-card-top">
                <div className="ai-queue-thumbs">
                  {vintageCastItems.slice(0, 4).map(({ item }) => (
                    <button
                      key={item.filePath}
                      type="button"
                      className="ai-queue-thumb-btn"
                      title={item.filename}
                      onClick={() => onQuickLook(item.filePath)}
                    >
                      <img
                        src={buildThumbUrl(item.filePath, 72, { mtime: item.modifiedAtUnixMs })}
                        alt={item.filename}
                        loading="lazy"
                        className="ai-queue-thumb"
                      />
                    </button>
                  ))}
                </div>
                <div className="ai-queue-card-copy">
                  <strong>{castLabelFor(vintageCastItems[0].cast, t)}</strong>
                  <span className="form-row-hint">
                    {vintageCastItems.length} photo(s) · _restored.jpg
                  </span>
                </div>
              </div>
              <div className="ai-queue-card-actions">
                <button
                  type="button"
                  className="btn btn-secondary studio-compact-btn"
                  data-testid="ai-queue-restore-batch-btn"
                  disabled={busyAction !== null}
                  onClick={() => void handleRestoreVintageBatch()}
                >
                  {restoreProgress
                    ? t.aiQueueRestoringProgress
                        .replace("{done}", String(restoreProgress.done))
                        .replace("{total}", String(restoreProgress.total))
                    : t.aiQueueRestoreBatchButton.replace(
                        "{count}",
                        String(vintageCastItems.length),
                      )}
                </button>
                <button
                  type="button"
                  className="btn btn-quiet studio-compact-btn"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void dismissKeysLocallyAndPersist(
                      vintageCastItems.map(({ item }) => `color_cast:${item.filePath}`),
                      "color_cast",
                    )
                  }
                >
                  {t.suggestionDismissAction}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
