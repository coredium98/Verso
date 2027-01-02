import { useState } from "react";
import type { TranslationCatalog } from "../i18n/types";
import type { PhotoExportFormat } from "../types/domain";
import { readLayout, saveLayout } from "../utils/layoutStorage";
import { Dialog } from "./Dialog";
import { SfIcon } from "./SfIcons";

interface ExportPhotosDialogProps {
  photoCount: number;
  t: TranslationCatalog;
  exporting: boolean;
  onConfirm: (options: {
    format: PhotoExportFormat;
    maxDimensionPx: number | null;
    alignFilesystemDates: boolean;
  }) => void;
  onClose: () => void;
}

type SizeKey = "full" | "3840" | "2048";

/** The choices of the last export. */
function readChoices() {
  const size = readLayout("exportSize");
  return {
    format: (readLayout("exportFormat") === "original" ? "original" : "jpeg") as PhotoExportFormat,
    size: (size === "3840" || size === "2048" ? size : "full") as SizeKey,
    datesFiles: readLayout("exportDatesFiles") !== "false",
  };
}

export function ExportPhotosDialog({
  photoCount,
  t,
  exporting,
  onConfirm,
  onClose,
}: ExportPhotosDialogProps) {
  const [last] = useState(readChoices);
  const [format, setFormat] = useState(last.format);
  const [resolutionKey, setResolutionKey] = useState(last.size);
  const [alignDates, setAlignDates] = useState(last.datesFiles);

  const maxDimensionPx = resolutionKey === "3840" ? 3840 : resolutionKey === "2048" ? 2048 : null;

  return (
    <Dialog
      title={t.exportDialogTitle}
      className="alert-dialog trim-dialog"
      busy={exporting}
      onClose={onClose}
    >
      <div className="series-dialog-header">
        <div>
          <h2 className="alert-title overview-heading-with-icon">
            <SfIcon name="square.and.arrow.up" size={17} />
            <span>
              {t.exportDialogTitle} ({photoCount})
            </span>
          </h2>
          <p className="alert-body" style={{ marginTop: "4px" }}>
            {t.exportDialogSubtitle}
          </p>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "12px" }}>
        <label className="export-field">
          <span>{t.exportFormatLabel}</span>
          <select
            className="select-field"
            value={format}
            disabled={exporting}
            onChange={(e) => setFormat(e.target.value as PhotoExportFormat)}
          >
            <option value="jpeg">{t.exportFormatJpeg}</option>
            <option value="original">{t.exportFormatOriginal}</option>
          </select>
        </label>

        {format !== "original" && (
          <label className="export-field">
            <span>{t.exportResolutionLabel}</span>
            <select
              className="select-field"
              value={resolutionKey}
              disabled={exporting}
              onChange={(e) => setResolutionKey(e.target.value as SizeKey)}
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
          data-default-action
          disabled={exporting || photoCount === 0}
          onClick={() => {
            saveLayout("exportFormat", format);
            saveLayout("exportSize", resolutionKey);
            saveLayout("exportDatesFiles", alignDates);
            onConfirm({ format, maxDimensionPx, alignFilesystemDates: alignDates });
          }}
        >
          {exporting ? t.exportingProgressLabel : `${t.exportConfirmButton} (${photoCount})`}
        </button>
      </div>
    </Dialog>
  );
}
