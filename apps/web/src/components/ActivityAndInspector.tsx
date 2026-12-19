import type { MediaMetadataDTO, RenameRecordDTO } from "../types/domain";
import type { TranslationCatalog } from "../i18n";

interface ActivityAndInspectorProps {
  width: number;
  activity: RenameRecordDTO[];
  selectedActivityID: string | null;
  inspectedMetadata: MediaMetadataDTO | null;
  t: TranslationCatalog;
  onSelectActivity: (record: RenameRecordDTO) => void;
  onQuickLook: (filePath: string) => void;
  onActivityContextMenu: (event: React.MouseEvent, record: RenameRecordDTO) => void;
  onClearActivity: () => void;
  onUndoRename: (recordID: string) => void;
  onRevealPath: (path: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function ActivityAndInspector({
  width,
  activity,
  selectedActivityID,
  inspectedMetadata,
  t,
  onSelectActivity,
  onQuickLook,
  onActivityContextMenu,
  onClearActivity,
  onUndoRename,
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

  const handleListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (activity.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const currentIndex = activity.findIndex((a) => a.id === selectedActivityID);
      const delta = event.key === "ArrowDown" ? 1 : -1;
      const nextIndex =
        currentIndex < 0 ? 0 : (currentIndex + delta + activity.length) % activity.length;
      onSelectActivity(activity[nextIndex]);
    }
  };

  return (
    <aside className="right-rail" style={{ width: `${width}px` }} data-window-drag="true">
      <section className="activity-box">
        <div
          className="sidebar-section-header"
          style={{ padding: "0 2px" }}
          data-window-zoom="true"
        >
          <span className="sidebar-section-title">{t.activityTitle}</span>
          {activity.length > 0 && (
            <button type="button" className="btn btn-quiet" onClick={onClearActivity}>
              {t.clearActivity}
            </button>
          )}
        </div>

        {activity.length === 0 ? (
          <p className="muted-note">{t.activityEmpty}</p>
        ) : (
          <div className="activity-list" role="listbox" tabIndex={0} onKeyDown={handleListKeyDown}>
            {activity.map((rec) => (
              <div
                key={rec.id}
                role="option"
                aria-selected={rec.id === selectedActivityID}
                title={rec.destinationPath}
                className={`activity-row ${rec.id === selectedActivityID ? "is-selected" : ""}`}
                onClick={() => onSelectActivity(rec)}
                onDoubleClick={() => onRevealPath(rec.destinationPath)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelectActivity(rec);
                  onActivityContextMenu(e, rec);
                }}
              >
                <div className="activity-row-main">
                  <span className="activity-new">{rec.newFilename}</span>
                  <span className="activity-old">{rec.originalFilename}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-quiet activity-undo-btn"
                  title={t.undoRenameTooltip}
                  aria-label={`${t.undoRenameAction} ${rec.newFilename}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onUndoRename(rec.id);
                  }}
                >
                  {t.undoRenameAction}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="inspector-box">
        <div className="sidebar-section-header" style={{ padding: 0 }}>
          <span className="sidebar-section-title">{t.inspectorTitle}</span>
          {inspectedMetadata && (
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => onQuickLook(inspectedMetadata.filePath)}
            >
              {t.quickLookAction}
            </button>
          )}
        </div>
        {!inspectedMetadata ? (
          <p className="muted-note">{t.inspectorEmpty}</p>
        ) : (
          <>
            <div className="meta-list" data-no-drag="true">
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
            <p className="muted-note" style={{ fontSize: "11px" }}>
              {t.metaPhase2Note}
            </p>
          </>
        )}
      </section>
    </aside>
  );
}
