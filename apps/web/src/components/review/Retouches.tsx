import { useState } from "react";
import { versoBridge } from "../../bridge/client";
import { useAction } from "../../hooks/useAction";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { ApplyMetadataBatchResultDTO } from "../../types/domain";
import { colorCastLabel } from "../../utils/colorCast";
import type { FadedPhoto, FolderTodo, RotationGroup } from "../../utils/folderTodo";
import { PhotoSamples, ReviewBucket, ReviewCard } from "./ReviewCard";

const MAX_SAMPLES = 4;
const RESTORE_STRENGTH = 0.75;

interface RetouchesProps {
  found: FolderTodo;
  t: TranslationCatalog;
  onQuickLook: (filePath: string) => void;
  onBatchApplied: (result: ApplyMetadataBatchResultDTO, notice: string) => void;
  onReloadNeeded: () => Promise<void> | void;
  /** Reads what is left to propose. */
  onAnswered: () => Promise<void>;
  onDismiss: (keys: string[]) => Promise<void>;
  onError: (message: string) => void;
}

/** The photos to turn, and those whose colors have faded. */
export function Retouches({
  found: { rotations, faded },
  t,
  onQuickLook,
  onBatchApplied,
  onReloadNeeded,
  onAnswered,
  onDismiss,
  onError,
}: RetouchesProps) {
  const { running, run } = useAction(onError);
  const [restoredCount, setRestoredCount] = useState<number | null>(null);

  const rotate = ({ degrees, photos }: RotationGroup) =>
    run(`rot:${degrees}`, async () => {
      const result = await versoBridge.invoke("rotateMediaLossless", {
        filePaths: photos.map((photo) => photo.filePath),
        degreesClockwise: degrees,
      });
      onBatchApplied(
        result,
        fill(t.aiQueueRotatedNotice, { count: result.updatedCount, deg: degrees }),
      );
      await onAnswered();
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
        await onDismiss(photos.map(({ photo }) => `color_cast:${photo.filePath}`));
        onBatchApplied(
          { updatedCount: photos.length, failedCount: 0, canUndoMetadata: false, updatedItems: [] },
          fill(t.aiQueueRestoredBatchNotice, { count: photos.length }),
        );
        await onReloadNeeded();
      } finally {
        setRestoredCount(null);
      }
    });

  const dismiss = (keys: string[]) => void run("dismiss", () => onDismiss(keys));
  const card = { t, isBusy: running !== null };

  return (
    <div className="ai-queue-grid" data-testid="retouches">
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
                onDismiss={() => dismiss(group.photos.map((photo) => `rotation:${photo.filePath}`))}
              >
                <PhotoSamples photos={group.photos.slice(0, MAX_SAMPLES)} onQuickLook={onQuickLook}>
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
            onDismiss={() => dismiss(faded.map(({ photo }) => `color_cast:${photo.filePath}`))}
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
  );
}
