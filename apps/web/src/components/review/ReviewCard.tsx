import type { ReactNode } from "react";
import type { TranslationCatalog } from "../../i18n/types";
import type { MediaMetadataDTO } from "../../types/domain";
import { buildThumbUrl } from "../../utils/thumbUrl";
import { SfIcon, type SfIconName } from "../SfIcons";

interface ReviewBucketProps {
  icon: SfIconName;
  title: string;
  testID: string;
  children: ReactNode;
}

/** The suggestions of one kind. */
export function ReviewBucket({ icon, title, testID, children }: ReviewBucketProps) {
  return (
    <div className="ai-queue-bucket" data-testid={testID}>
      <div className="ai-queue-bucket-title">
        <SfIcon name={icon} size={14} />
        <span>{title}</span>
      </div>
      {children}
    </div>
  );
}

interface ReviewCardProps {
  t: TranslationCatalog;
  applyLabel: string;
  applyTestID?: string;
  isBusy: boolean;
  onApply: () => void;
  onDismiss: () => void;
  /** When refusing says more than "ignore". */
  dismissLabel?: string;
  /** A third answer. */
  otherAction?: { label: string; run: () => void };
  children: ReactNode;
}

/** A suggestion to accept or to refuse. */
export function ReviewCard({
  t,
  applyLabel,
  applyTestID,
  isBusy,
  onApply,
  onDismiss,
  dismissLabel = t.suggestionDismissAction,
  otherAction,
  children,
}: ReviewCardProps) {
  return (
    <div className="ai-queue-card">
      {children}
      <div className="ai-queue-card-actions">
        <button
          type="button"
          className="btn btn-secondary studio-compact-btn"
          data-testid={applyTestID}
          disabled={isBusy}
          onClick={onApply}
        >
          {applyLabel}
        </button>
        {otherAction && (
          <button
            type="button"
            className="btn btn-quiet studio-compact-btn"
            disabled={isBusy}
            onClick={otherAction.run}
          >
            {otherAction.label}
          </button>
        )}
        <button
          type="button"
          className="btn btn-quiet studio-compact-btn"
          disabled={isBusy}
          onClick={onDismiss}
        >
          {dismissLabel}
        </button>
      </div>
    </div>
  );
}

interface PhotoThumbProps {
  photo: MediaMetadataDTO;
  size?: number;
  onQuickLook: (filePath: string) => void;
}

/** A small photo that opens with a click. */
export function PhotoThumb({ photo, size = 72, onQuickLook }: PhotoThumbProps) {
  return (
    <button
      type="button"
      className="ai-queue-thumb-btn"
      title={photo.filename}
      onClick={() => onQuickLook(photo.filePath)}
    >
      <img
        src={buildThumbUrl(photo.filePath, size, { mtime: photo.modifiedAtUnixMs })}
        alt={photo.filename}
        loading="lazy"
        className="ai-queue-thumb"
      />
    </button>
  );
}

interface PhotoSamplesProps {
  photos: MediaMetadataDTO[];
  onQuickLook: (filePath: string) => void;
  children: ReactNode;
}

/** Some photos of a suggestion, with its text beside them. */
export function PhotoSamples({ photos, onQuickLook, children }: PhotoSamplesProps) {
  return (
    <div className="ai-queue-card-top">
      <div className="ai-queue-thumbs">
        {photos.map((photo) => (
          <PhotoThumb key={photo.filePath} photo={photo} onQuickLook={onQuickLook} />
        ))}
      </div>
      <div className="ai-queue-card-copy">{children}</div>
    </div>
  );
}
