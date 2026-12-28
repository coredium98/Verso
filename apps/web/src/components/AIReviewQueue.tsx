import { useState } from "react";
import { versoBridge } from "../bridge/client";
import {
  useReviewSuggestions,
  type CaptionSuggestion,
  type FadedPhoto,
  type RotationGroup,
} from "../hooks/useReviewSuggestions";
import type { ScanInsights } from "../hooks/useScanInsights";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type {
  ApplyMetadataBatchResultDTO,
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  UILanguage,
} from "../types/domain";
import type { BatchEventDateGroup } from "../utils/aiPredictions";
import { colorCastLabel } from "../utils/colorCast";
import { errorMessage } from "../utils/errors";
import { mergeEditResults } from "../utils/photoEdits";
import { PhotoSamples, PhotoThumb, ReviewBucket, ReviewCard } from "./review/ReviewCard";
import { SfIcon } from "./SfIcons";

const MAX_DATE_GROUPS = 6;
const MAX_PLACE_GROUPS = 4;
const MAX_CAPTIONS = 4;
const MAX_SAMPLES = 4;
const RESTORE_STRENGTH = 0.75;

interface AIReviewQueueProps {
  ruleID: string;
  relativeSubfolderPath: string | null;
  items: MediaMetadataDTO[];
  scanInsights: ScanInsights;
  /** What was refused, now or earlier. */
  dismissedKeys: Set<string>;
  streamingMetadata: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  onQuickLook: (filePath: string) => void;
  onBatchApplied: (result: ApplyMetadataBatchResultDTO, notice: string) => void;
  onReloadNeeded: () => Promise<void> | void;
  onRotated: (photos: MediaMetadataDTO[]) => void;
  onDismiss: (keys: string[]) => void;
  onError: (message: string) => void;
}

function datePatch({ exifDateString, iptcDateString }: BatchEventDateGroup): MediaMetadataPatchDTO {
  return { exifDateString, iptcDateString };
}

/** Everything the app suggests for a folder, to accept or to refuse. */
export function AIReviewQueue({
  ruleID,
  relativeSubfolderPath,
  items,
  scanInsights,
  dismissedKeys,
  streamingMetadata,
  language,
  t,
  onQuickLook,
  onBatchApplied,
  onReloadNeeded,
  onRotated,
  onDismiss,
  onError,
}: AIReviewQueueProps) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [restoredCount, setRestoredCount] = useState<number | null>(null);
  const suggestions = useReviewSuggestions({
    ruleID,
    relativeSubfolderPath,
    items,
    insights: scanInsights,
    dismissedKeys,
    streamingMetadata,
    language,
  });
  const { dates, places, captions, rotations, faded, safe } = suggestions;
  if (suggestions.isEmpty) return null;

  const run = async (name: string, action: () => Promise<void>) => {
    setBusyAction(name);
    try {
      await action();
    } catch (error: unknown) {
      onError(errorMessage(error));
    } finally {
      setBusyAction(null);
    }
  };

  const applyToGroup = (
    group: { groupID: string; filePaths: string[] },
    patch: MediaMetadataPatchDTO,
    label: string,
    notice: string,
  ) =>
    run(group.groupID, async () => {
      const { filePaths } = group;
      const result = await versoBridge.invoke("applyMetadataBatch", { filePaths, patch });
      onBatchApplied(result, fill(notice, { label, count: result.updatedCount }));
    });

  const applyCaptions = (entries: CaptionSuggestion[]) =>
    run("captions", async () => {
      const undoGroupID = crypto.randomUUID();
      const results: ApplyMetadataBatchResultDTO[] = [];
      for (const { photo, caption } of entries) {
        const edit = { filePaths: [photo.filePath], patch: { caption }, undoGroupID };
        results.push(await versoBridge.invoke("applyMetadataBatch", edit));
      }
      const merged = mergeEditResults(results);
      onBatchApplied(merged, fill(t.aiQueueCaptionsSavedNotice, { count: merged.updatedCount }));
    });

  const rotate = ({ degrees, photos }: RotationGroup) =>
    run(`rot:${degrees}`, async () => {
      const result = await versoBridge.invoke("rotateMediaLossless", {
        filePaths: photos.map((photo) => photo.filePath),
        degreesClockwise: degrees,
      });
      onRotated(result.updatedItems ?? []);
      onBatchApplied(
        result,
        fill(t.aiQueueRotatedNotice, { count: result.updatedCount, deg: degrees }),
      );
    });

  const restore = (photos: FadedPhoto[]) =>
    run("restore", async () => {
      setRestoredCount(0);
      try {
        for (const [index, { photo }] of photos.entries()) {
          await versoBridge.invoke("saveRestoredPhotoCopy", {
            filePath: photo.filePath,
            strength: RESTORE_STRENGTH,
          });
          setRestoredCount(index + 1);
        }
        onDismiss(photos.map(({ photo }) => `color_cast:${photo.filePath}`));
        onBatchApplied(
          { updatedCount: photos.length, failedCount: 0, canUndoMetadata: false, updatedItems: [] },
          fill(t.aiQueueRestoredBatchNotice, { count: photos.length }),
        );
        await onReloadNeeded();
      } finally {
        setRestoredCount(null);
      }
    });

  const approveAllSafe = () =>
    run("safeAll", async () => {
      // One click is one action: a single undo reverts all of it.
      const undoGroupID = crypto.randomUUID();
      const results: ApplyMetadataBatchResultDTO[] = [];
      if (safe.faces.length > 0) {
        const approvals = safe.faces.map(({ filePath, faceRegion, suggestedName }) => ({
          filePath,
          faceRegion: { ...faceRegion, name: suggestedName },
        }));
        results.push(
          await versoBridge.invoke("approveFaceSuggestions", { approvals, undoGroupID }),
        );
        suggestions.clearFaces();
      }
      const edits = [
        ...safe.dates.map((group) => ({ filePaths: group.filePaths, patch: datePatch(group) })),
        ...safe.places.map(({ filePaths, patch }) => ({ filePaths, patch })),
        ...safe.captions.map(({ photo, caption }) => ({
          filePaths: [photo.filePath],
          patch: { caption },
        })),
      ];
      for (const edit of edits) {
        results.push(await versoBridge.invoke("applyMetadataBatch", { ...edit, undoGroupID }));
      }
      const merged = mergeEditResults(results);
      onBatchApplied(merged, fill(t.aiQueueSafeAppliedNotice, { count: merged.updatedCount }));
    });

  const isBusy = busyAction !== null;
  const card = { t, isBusy };
  const applyLabel = (count: number) => fill(t.aiQueueApplyBatchButton, { count });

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
        {safe.count > 0 && (
          <button
            type="button"
            className="btn btn-primary"
            data-testid="ai-queue-approve-all-safe-btn"
            disabled={isBusy}
            onClick={() => void approveAllSafe()}
          >
            <SfIcon name="sparkles" size={13} />
            <span>
              {busyAction === "safeAll"
                ? t.aiQueueApplyingLabel
                : fill(t.aiQueueApproveAllSafeButton, { count: safe.count })}
            </span>
          </button>
        )}
      </div>

      <div className="ai-queue-grid">
        {dates.length > 0 && (
          <ReviewBucket
            icon="calendar"
            title={`${t.aiQueueSectionEventsDates} (${dates.length})`}
            testID="ai-queue-events-bucket"
          >
            <div className="ai-queue-cards">
              {dates.slice(0, MAX_DATE_GROUPS).map((group) => (
                <ReviewCard
                  key={group.groupID}
                  {...card}
                  applyLabel={applyLabel(group.filePaths.length)}
                  applyTestID={`apply-event-group-${group.displayLabel}`}
                  onApply={() =>
                    void applyToGroup(
                      group,
                      datePatch(group),
                      group.displayLabel,
                      t.aiQueueDateAppliedNotice,
                    )
                  }
                  onDismiss={() => onDismiss(group.dismissKeys)}
                >
                  <PhotoSamples photos={group.sampleItems} onQuickLook={onQuickLook}>
                    <div className="ai-queue-card-headline">
                      <strong title={group.title}>{group.title}</strong>
                      <span className="ai-queue-confidence-pill">{group.confidence}%</span>
                    </div>
                    <span className="ai-queue-card-value">{group.displayLabel}</span>
                    <span className="form-row-hint">{group.reason}</span>
                  </PhotoSamples>
                </ReviewCard>
              ))}
            </div>
          </ReviewBucket>
        )}

        {places.length > 0 && (
          <ReviewBucket
            icon="mappin.and.ellipse"
            title={`${t.aiQueueSectionRollPlaces} (${places.length})`}
            testID="ai-queue-places-bucket"
          >
            <div className="ai-queue-cards">
              {places.slice(0, MAX_PLACE_GROUPS).map((group) => (
                <ReviewCard
                  key={group.groupID}
                  {...card}
                  applyLabel={applyLabel(group.filePaths.length)}
                  onApply={() =>
                    void applyToGroup(
                      group,
                      group.patch,
                      group.placeLabel,
                      t.aiQueuePlaceAppliedNotice,
                    )
                  }
                  onDismiss={() => onDismiss(group.dismissKeys)}
                >
                  <PhotoSamples photos={group.sampleItems} onQuickLook={onQuickLook}>
                    <div className="ai-queue-card-headline">
                      <strong title={group.title}>{group.placeLabel}</strong>
                      <span className="ai-queue-confidence-pill">{group.confidence}%</span>
                    </div>
                    <span className="form-row-hint">{group.reason}</span>
                  </PhotoSamples>
                </ReviewCard>
              ))}
            </div>
          </ReviewBucket>
        )}

        {captions.length > 0 && (
          <ReviewBucket
            icon="sparkles"
            title={`${t.aiQueueSectionCaptions} (${captions.length})`}
            testID="ai-queue-captions-bucket"
          >
            <ReviewCard
              {...card}
              applyLabel={
                busyAction === "captions" ? t.aiQueueApplyingLabel : applyLabel(captions.length)
              }
              applyTestID="ai-queue-apply-captions-btn"
              onApply={() => void applyCaptions(captions)}
              onDismiss={() => onDismiss(captions.map((entry) => entry.dismissKey))}
            >
              <div className="ai-queue-caption-list">
                {captions.slice(0, MAX_CAPTIONS).map(({ photo, caption }) => (
                  <div key={photo.filePath} className="ai-queue-caption-row">
                    <PhotoThumb photo={photo} size={64} onQuickLook={onQuickLook} />
                    <div className="ai-queue-card-copy">
                      <strong className="ai-queue-caption-text">« {caption} »</strong>
                      <span className="form-row-hint">{photo.filename}</span>
                    </div>
                  </div>
                ))}
              </div>
            </ReviewCard>
          </ReviewBucket>
        )}

        {rotations.length > 0 && (
          <ReviewBucket
            icon="sparkles"
            title={t.aiQueueSectionRotations}
            testID="ai-queue-rotations-bucket"
          >
            <div className="ai-queue-cards">
              {rotations.map((group) => (
                <ReviewCard
                  key={group.degrees}
                  {...card}
                  applyLabel={fill(t.aiQueueRotateBatchButton, {
                    deg: group.degrees,
                    count: group.photos.length,
                  })}
                  applyTestID={`ai-queue-rotate-${group.degrees}-btn`}
                  onApply={() => void rotate(group)}
                  onDismiss={() =>
                    onDismiss(group.photos.map((photo) => `rotation:${photo.filePath}`))
                  }
                >
                  <PhotoSamples
                    photos={group.photos.slice(0, MAX_SAMPLES)}
                    onQuickLook={onQuickLook}
                  >
                    <strong>
                      {t.suggestionRotationLabel} {group.degrees}°
                    </strong>
                    <span className="form-row-hint">
                      {fill(t.photoCountLabel, { count: group.photos.length })}
                    </span>
                  </PhotoSamples>
                </ReviewCard>
              ))}
            </div>
          </ReviewBucket>
        )}

        {faded.length > 0 && (
          <ReviewBucket
            icon="sparkles"
            title={`${t.aiQueueSectionColorCast} (${faded.length})`}
            testID="ai-queue-color-cast-bucket"
          >
            <ReviewCard
              {...card}
              applyLabel={
                restoredCount === null
                  ? fill(t.aiQueueRestoreBatchButton, { count: faded.length })
                  : fill(t.aiQueueRestoringProgress, { done: restoredCount, total: faded.length })
              }
              applyTestID="ai-queue-restore-batch-btn"
              onApply={() => void restore(faded)}
              onDismiss={() => onDismiss(faded.map(({ photo }) => `color_cast:${photo.filePath}`))}
            >
              <PhotoSamples
                photos={faded.slice(0, MAX_SAMPLES).map(({ photo }) => photo)}
                onQuickLook={onQuickLook}
              >
                <strong>{colorCastLabel(faded[0].cast, t)}</strong>
                <span className="form-row-hint">
                  {fill(t.photoCountLabel, { count: faded.length })} · _restored.jpg
                </span>
              </PhotoSamples>
            </ReviewCard>
          </ReviewBucket>
        )}
      </div>
    </section>
  );
}
