import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { TranslationCatalog } from "../i18n/types";
import type { SouvenirBookLayout } from "../types/domain";
import { SfIcon } from "./SfIcons";

interface ExportBookDialogProps {
  defaultTitle: string;
  defaultSubtitle?: string;
  photoCount: number;
  exporting: boolean;
  t: TranslationCatalog;
  onConfirm: (options: { title: string; subtitle: string; layout: SouvenirBookLayout }) => void;
  onClose: () => void;
}

export function ExportBookDialog({
  defaultTitle,
  defaultSubtitle = "",
  photoCount,
  exporting,
  t,
  onConfirm,
  onClose,
}: ExportBookDialogProps) {
  const [title, setTitle] = useState(defaultTitle);
  const [subtitle, setSubtitle] = useState(defaultSubtitle);
  const [layout, setLayout] = useState<SouvenirBookLayout>("onePerPage");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !exporting) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [exporting, onClose]);

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.exportBookTitle}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !exporting) onClose();
      }}
    >
      <div className="modal-sheet export-dialog">
        <div className="settings-modal-header">
          <div className="settings-modal-title-row">
            <SfIcon name="square.and.arrow.up" size={18} />
            <h2>
              {t.exportBookTitle} ({photoCount})
            </h2>
          </div>
          <button
            type="button"
            className="glass-icon-btn"
            aria-label={t.closeAction}
            disabled={exporting}
            onClick={onClose}
          >
            <SfIcon name="xmark" size={14} />
          </button>
        </div>

        <div className="export-dialog-body">
          <p className="meta-muted" style={{ margin: 0 }}>
            {t.exportBookSubtitle}
          </p>

          <label className="export-field">
            <span className="settings-row-label">{t.exportBookTitleLabel}</span>
            <input
              type="text"
              className="input-field"
              data-testid="book-title-input"
              value={title}
              disabled={exporting}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <label className="export-field">
            <span className="settings-row-label">{t.exportBookSubtitleLabel}</span>
            <input
              type="text"
              className="input-field"
              value={subtitle}
              disabled={exporting}
              onChange={(e) => setSubtitle(e.target.value)}
            />
          </label>

          <label className="export-field">
            <span className="settings-row-label">{t.exportBookLayoutLabel}</span>
            <select
              className="select-field"
              data-testid="book-layout-select"
              value={layout}
              disabled={exporting}
              onChange={(e) => setLayout(e.target.value as SouvenirBookLayout)}
            >
              <option value="onePerPage">{t.exportBookLayoutOne}</option>
              <option value="twoPerPage">{t.exportBookLayoutTwo}</option>
            </select>
          </label>
        </div>

        <div className="dialog-footer">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={exporting}
            onClick={onClose}
          >
            {t.cancelAction}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-testid="book-export-confirm-btn"
            disabled={exporting || photoCount === 0}
            onClick={() => onConfirm({ title: title.trim() || defaultTitle, subtitle, layout })}
          >
            {exporting ? t.exportBookGenerating : t.exportBookConfirmButton}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
