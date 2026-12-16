import type { MediaMetadataDTO, RenameRecordDTO } from "../types/domain";
import type { TranslationCatalog } from "../i18n";

interface ActivityAndInspectorProps {
  activity: RenameRecordDTO[];
  selectedActivityID: string | null;
  inspectedMetadata: MediaMetadataDTO | null;
  t: TranslationCatalog;
  onSelectActivity: (record: RenameRecordDTO) => void;
  onClearActivity: () => void;
  onRevealPath: (path: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function ActivityAndInspector({
  activity,
  selectedActivityID,
  inspectedMetadata,
  t,
  onSelectActivity,
  onClearActivity,
  onRevealPath,
}: ActivityAndInspectorProps) {
  const formatKind = (kind: MediaMetadataDTO["mediaKind"]): string => {
    switch (kind) {
      case "photo":
        return t.kindPhoto;
      case "video":
        return t.kindVideo;
      case "other":
        return t.kindOther;
    }
  };

  return (
    <aside className="right-rail">
      <section className="activity-box">
        <div className="panel-header">
          <span className="section-eyebrow">{t.activityTitle}</span>
          {activity.length > 0 && (
            <button type="button" className="btn btn-ghost" onClick={onClearActivity}>
              {t.clearActivity}
            </button>
          )}
        </div>

        {activity.length === 0 ? (
          <p className="muted-note">{t.activityEmpty}</p>
        ) : (
          <div className="activity-list">
            {activity.map((rec) => (
              <button
                key={rec.id}
                type="button"
                className={`activity-item ${rec.id === selectedActivityID ? "is-selected" : ""}`}
                onClick={() => onSelectActivity(rec)}
                onDoubleClick={() => onRevealPath(rec.destinationPath)}
              >
                <span className="activity-new">{rec.newFilename}</span>
                <span className="activity-old">{rec.originalFilename}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="inspector-box">
        <span className="section-eyebrow">{t.inspectorTitle}</span>
        {!inspectedMetadata ? (
          <p className="muted-note">{t.inspectorEmpty}</p>
        ) : (
          <>
            <div className="meta-grid">
              <div className="meta-row">
                <span className="meta-key">{t.metaKind}</span>
                <span className="meta-val">{formatKind(inspectedMetadata.mediaKind)}</span>
              </div>
              <div className="meta-row">
                <span className="meta-key">{t.metaSize}</span>
                <span className="meta-val">{formatBytes(inspectedMetadata.fileSizeBytes)}</span>
              </div>
              {inspectedMetadata.pixelWidth && inspectedMetadata.pixelHeight && (
                <div className="meta-row">
                  <span className="meta-key">{t.metaDimensions}</span>
                  <span className="meta-val">
                    {inspectedMetadata.pixelWidth} × {inspectedMetadata.pixelHeight}
                  </span>
                </div>
              )}
              <div className="meta-row">
                <span className="meta-key">{t.metaCaptureDate}</span>
                <span className="meta-val">
                  {inspectedMetadata.captureDateRaw ?? t.metaNoExifDate}
                </span>
              </div>
              {(inspectedMetadata.cameraMake || inspectedMetadata.cameraModel) && (
                <div className="meta-row">
                  <span className="meta-key">{t.metaDevice}</span>
                  <span className="meta-val">
                    {[inspectedMetadata.cameraMake, inspectedMetadata.cameraModel]
                      .filter(Boolean)
                      .join(" ")}
                  </span>
                </div>
              )}
              <div className="meta-row">
                <span className="meta-key">{t.metaLocation}</span>
                <span className="meta-val">
                  {inspectedMetadata.gps
                    ? `${inspectedMetadata.gps.latitude.toFixed(5)}, ${inspectedMetadata.gps.longitude.toFixed(5)}`
                    : t.metaNoLocation}
                </span>
              </div>
            </div>
            <p className="muted-note">{t.metaPhase2Note}</p>
          </>
        )}
      </section>
    </aside>
  );
}
