import { useState } from "react";
import { createPortal } from "react-dom";
import type { TranslationCatalog } from "../i18n/types";
import type { PhotoExportFormat, UILanguage } from "../types/domain";
import { SfIcon } from "./SfIcons";

interface ExportPhotosDialogProps {
  photoCount: number;
  language: UILanguage;
  t: TranslationCatalog;
  exporting: boolean;
  onConfirm: (options: {
    format: PhotoExportFormat;
    maxDimensionPx: number | null;
    alignFilesystemDates: boolean;
  }) => void;
  onClose: () => void;
}

export function ExportPhotosDialog({
  photoCount,
  language,
  t,
  exporting,
  onConfirm,
  onClose,
}: ExportPhotosDialogProps) {
  const [format, setFormat] = useState<PhotoExportFormat>("jpeg");
  const [resolutionKey, setResolutionKey] = useState<"full" | "3840" | "2048">("full");
  const [alignDates, setAlignDates] = useState(true);

  const maxDimensionPx = resolutionKey === "3840" ? 3840 : resolutionKey === "2048" ? 2048 : null;

  const dialog = (
    <div
      className="alert-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-photos-title"
      data-no-window-drag="true"
      onClick={() => {
        if (!exporting) onClose();
      }}
    >
      <div
        className="alert-dialog settings-dialog"
        style={{ maxWidth: "500px" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="series-dialog-header">
          <div>
            <h2 id="export-photos-title" className="alert-title overview-heading-with-icon">
              <SfIcon name="square.and.arrow.up" size={17} />
              <span>
                {t.exportDialogTitle} ({photoCount})
              </span>
            </h2>
            <p className="alert-body" style={{ marginTop: "4px" }}>
              {t.exportDialogSubtitle}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-quiet"
            disabled={exporting}
            onClick={onClose}
            aria-label={language === "en" ? "Close" : "Fermer"}
          >
            ✕
          </button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "12px" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
            <span className="form-row-label">{t.exportFormatLabel}</span>
            <select
              className="select-field"
              value={format}
              disabled={exporting}
              onChange={(e) => setFormat(e.target.value as PhotoExportFormat)}
            >
              <option value="jpeg">{t.exportFormatJpeg}</option>
              <option value="heic">{t.exportFormatHeic}</option>
              <option value="original">{t.exportFormatOriginal}</option>
            </select>
          </label>

          {format !== "original" && (
            <label style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
              <span className="form-row-label">{t.exportResolutionLabel}</span>
              <select
                className="select-field"
                value={resolutionKey}
                disabled={exporting}
                onChange={(e) => setResolutionKey(e.target.value as "full" | "3840" | "2048")}
              >
                <option value="full">{t.exportResFull}</option>
                <option value="3840">{t.exportRes4k}</option>
                <option value="2048">{t.exportRes2k}</option>
              </select>
            </label>
          )}

          <label
            className="grouped-tray"
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: "10px",
              padding: "10px 12px",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={alignDates}
              disabled={exporting}
              onChange={(e) => setAlignDates(e.target.checked)}
              style={{ marginTop: "3px" }}
            />
            <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
              <span style={{ fontWeight: 600, fontSize: "12.5px" }}>
                {t.exportAlignDatesCheckbox}
              </span>
              <span className="form-row-hint">{t.exportAlignDatesHint}</span>
            </div>
          </label>
        </div>

        <div className="alert-buttons" style={{ marginTop: "16px" }}>
          <button type="button" className="btn" disabled={exporting} onClick={onClose}>
            {t.cancelAction}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={exporting || photoCount === 0}
            onClick={() =>
              onConfirm({
                format,
                maxDimensionPx,
                alignFilesystemDates: alignDates,
              })
            }
          >
            {exporting ? t.exportingProgressLabel : `${t.exportConfirmButton} (${photoCount})`}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(dialog, document.body) : dialog;
}
