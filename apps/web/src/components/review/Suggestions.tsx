import { versoBridge } from "../../bridge/client";
import { useAction } from "../../hooks/useAction";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { ApplyMetadataBatchResultDTO, MediaMetadataPatchDTO } from "../../types/domain";
import { describeDateSource } from "../../utils/dateSources";
import {
  facesOf,
  pathsOf,
  type CaptionSuggestion,
  type DateGroup,
  type FolderTodo,
  type PlaceGroup,
} from "../../utils/folderTodo";
import { mergeEditResults, placePatch } from "../../utils/photoEdits";
import { photoPlace } from "../../utils/photoFields";
import { SfIcon } from "../SfIcons";
import { PhotoSamples, PhotoThumb, ReviewBucket, ReviewCard } from "./ReviewCard";

const MAX_DATE_GROUPS = 6;
const MAX_PLACE_GROUPS = 4;
const MAX_CAPTIONS = 4;
const MAX_SAMPLES = 4;

interface SuggestionsProps {
  found: FolderTodo;
  t: TranslationCatalog;
  onQuickLook: (filePath: string) => void;
  onBatchApplied: (result: ApplyMetadataBatchResultDTO, notice: string) => void;
  /** Reads what is left to propose. */
  onAnswered: () => Promise<void>;
  onDismiss: (keys: string[]) => Promise<void>;
  onError: (message: string) => void;
}

function datePatch({ date: { exifDateString } }: DateGroup): MediaMetadataPatchDTO {
  return { exifDateString };
}

function groupTitle({ title, otherRoll }: DateGroup, t: TranslationCatalog): string {
  return otherRoll ? `${title} · ${fill(t.rollLabel, { roll: otherRoll })}` : title;
}

/** The dates, places and captions that Verso proposes, to accept or to refuse. */
export function Suggestions({
  found,
  t,
  onQuickLook,
  onBatchApplied,
  onAnswered,
  onDismiss,
  onError,
}: SuggestionsProps) {
  const { running: busyAction, run } = useAction(onError);
  const { dates, places, captions, safeCount } = found;
  const isSafe = (entry: { isSafe: boolean }) => entry.isSafe;
  const safeFaces = facesOf(found.faces).filter(isSafe);
  const dismiss = (keys: string[]) => void run("dismiss", () => onDismiss(keys));

  const applyToGroup = (
    { groupID, photos }: DateGroup | PlaceGroup,
    patch: MediaMetadataPatchDTO,
    label: string,
    notice: string,
  ) =>
    run(groupID, async () => {
      const edit = { filePaths: pathsOf(photos), patch };
      const result = await versoBridge.invoke("applyMetadataBatch", edit);
      onBatchApplied(result, fill(notice, { label, count: result.updatedCount }));
      await onAnswered();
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
      await onAnswered();
    });

  const approveAllSafe = () =>
    run("safeAll", async () => {
      // One click is one action: a single undo reverts all of it.
      const undoGroupID = crypto.randomUUID();
      const results: ApplyMetadataBatchResultDTO[] = [];
      if (safeFaces.length > 0) {
        const approvals = safeFaces.map(({ filePath, faceRegion }) => ({ filePath, faceRegion }));
        results.push(
          await versoBridge.invoke("approveFaceSuggestions", { approvals, undoGroupID }),
        );
      }
      const edits = [
        ...dates.filter(isSafe).map((group) => ({
          filePaths: pathsOf(group.photos),
          patch: datePatch(group),
        })),
        ...places.filter(isSafe).map(({ photos, place }) => ({
          filePaths: pathsOf(photos),
          patch: placePatch(place),
        })),
        ...captions.filter(isSafe).map(({ photo, caption }) => ({
          filePaths: [photo.filePath],
          patch: { caption },
        })),
      ];
      for (const edit of edits) {
        results.push(await versoBridge.invoke("applyMetadataBatch", { ...edit, undoGroupID }));
      }
      const merged = mergeEditResults(results);
      onBatchApplied(merged, fill(t.aiQueueSafeAppliedNotice, { count: merged.updatedCount }));
      await onAnswered();
    });

  const isBusy = busyAction !== null;
  const card = { t, isBusy };
  const applyLabel = (count: number) => fill(t.aiQueueApplyBatchButton, { count });

  return (
    <div className="ai-queue-section" data-testid="ai-review-queue">
      <div className="ai-queue-header">
        <span className="form-row-hint">{t.aiQueueSubtitle}</span>
        {safeCount > 0 && (
          <div className="ai-queue-safe">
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
                  : fill(t.aiQueueApproveAllSafeButton, { count: safeCount })}
              </span>
            </button>
            {safeFaces.length > 0 && (
              <span className="form-row-hint">
                {fill(t.aiQueueSafeFaces, { count: safeFaces.length })}
              </span>
            )}
          </div>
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
                  applyLabel={applyLabel(group.photos.length)}
                  applyTestID={`apply-event-group-${group.date.displayLabel}`}
                  onApply={() =>
                    void applyToGroup(
                      group,
                      datePatch(group),
                      group.date.displayLabel,
                      t.aiQueueDateAppliedNotice,
                    )
                  }
                  onDismiss={() => dismiss(group.dismissKeys)}
                >
                  <PhotoSamples
                    photos={group.photos.slice(0, MAX_SAMPLES)}
                    onQuickLook={onQuickLook}
                  >
                    <div className="ai-queue-card-headline">
                      <strong title={groupTitle(group, t)}>{groupTitle(group, t)}</strong>
                      <span className="ai-queue-confidence-pill">{group.date.confidence}%</span>
                    </div>
                    <span className="ai-queue-card-value">{group.date.displayLabel}</span>
                    <span className="form-row-hint">{describeDateSource(group.date, t)}</span>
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
                  applyLabel={applyLabel(group.photos.length)}
                  onApply={() =>
                    void applyToGroup(
                      group,
                      placePatch(group.place),
                      photoPlace(group.place) ?? "",
                      t.aiQueuePlaceAppliedNotice,
                    )
                  }
                  onDismiss={() => dismiss(group.dismissKeys)}
                >
                  <PhotoSamples
                    photos={group.photos.slice(0, MAX_SAMPLES)}
                    onQuickLook={onQuickLook}
                  >
                    <div className="ai-queue-card-headline">
                      <strong title={fill(t.rollLabel, { roll: group.roll })}>
                        {photoPlace(group.place)}
                      </strong>
                      <span className="ai-queue-confidence-pill">{group.confidence}%</span>
                    </div>
                    <span className="form-row-hint">
                      {fill(t.reasonSameRoll, { roll: group.roll, filename: group.evidence })}
                    </span>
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
              onDismiss={() => dismiss(captions.map((entry) => entry.dismissKey))}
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
      </div>
    </div>
  );
}
