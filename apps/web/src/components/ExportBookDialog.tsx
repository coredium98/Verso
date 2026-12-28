import { useState } from "react";
import type { TranslationCatalog } from "../i18n/types";
import type { SouvenirBookLayout, SouvenirBookTheme } from "../types/domain";
import { Dialog } from "./Dialog";
import { SfIcon } from "./SfIcons";

interface ExportBookDialogProps {
  defaultTitle: string;
  defaultSubtitle?: string;
  photoCount: number;
  exporting: boolean;
  t: TranslationCatalog;
  onConfirm: (options: {
    title: string;
    subtitle: string;
    layout: SouvenirBookLayout;
    theme: SouvenirBookTheme;
    sortChronologically: boolean;
  }) => void;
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
  const [theme, setTheme] = useState<SouvenirBookTheme>("appleWhite");
  const [sortChronologically, setSortChronologically] = useState(true);

  const themes: Array<{ id: SouvenirBookTheme; label: string; className: string }> = [
    { id: "appleWhite", label: t.exportBookThemeWhite, className: "is-apple-white" },
    { id: "warmLinen", label: t.exportBookThemeLinen, className: "is-warm-linen" },
    { id: "museumDark", label: t.exportBookThemeDark, className: "is-museum-dark" },
  ];

  const layouts: Array<{ id: SouvenirBookLayout; label: string }> = [
    { id: "onePerPage", label: t.exportBookLayoutOne },
    { id: "twoPerPage", label: t.exportBookLayoutTwo },
    { id: "mosaicGrid", label: t.exportBookLayoutMosaic },
  ];

  return (
    <Dialog
      title={t.exportBookTitle}
      className="modal-sheet export-dialog export-book-dialog"
      busy={exporting}
      onClose={onClose}
    >
      <div className="settings-modal-header">
        <div className="settings-modal-title-row">
          <SfIcon name="square.and.arrow.up" size={18} />
          <h2>
            {t.exportBookTitle} ({photoCount})
          </h2>
        </div>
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

        {/* Editorial Theme Visual Picker */}
        <div className="export-field">
          <span className="settings-row-label">{t.exportBookThemeLabel}</span>
          <div className="book-theme-grid">
            {themes.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`book-theme-${item.id}`}
                disabled={exporting}
                className={`book-theme-card ${item.className} ${theme === item.id ? "is-selected" : ""}`}
                onClick={() => setTheme(item.id)}
              >
                <div className="book-theme-page-preview" aria-hidden="true">
                  <span className="book-theme-preview-photo" />
                  <span className="book-theme-preview-title" />
                  <span className="book-theme-preview-rule" />
                </div>
                <span className="book-theme-label">{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Editorial Layout Visual Picker */}
        <div className="export-field">
          <span className="settings-row-label">{t.exportBookLayoutLabel}</span>
          <div className="book-layout-grid">
            {layouts.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`book-layout-${item.id}`}
                disabled={exporting}
                className={`book-layout-card ${layout === item.id ? "is-selected" : ""}`}
                onClick={() => setLayout(item.id)}
              >
                <div className={`book-layout-wireframe is-${item.id}`} aria-hidden="true">
                  {item.id === "onePerPage" && <span className="wf-box wf-full" />}
                  {item.id === "twoPerPage" && (
                    <>
                      <span className="wf-box wf-half" />
                      <span className="wf-box wf-half" />
                    </>
                  )}
                  {item.id === "mosaicGrid" && (
                    <>
                      <span className="wf-box wf-hero" />
                      <div className="wf-row">
                        <span className="wf-box wf-col" />
                        <span className="wf-box wf-col" />
                      </div>
                    </>
                  )}
                </div>
                <span className="book-layout-label">{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="settings-row" style={{ padding: "4px 0" }}>
          <span className="settings-row-label">{t.exportBookSortChronoLabel}</span>
          <button
            type="button"
            role="switch"
            aria-checked={sortChronologically}
            data-testid="book-sort-chrono-switch"
            disabled={exporting}
            className="mac-switch"
            onClick={() => setSortChronologically((v) => !v)}
          >
            <span className="mac-switch-thumb" />
          </button>
        </div>
      </div>

      <div className="dialog-footer">
        <button type="button" className="btn btn-secondary" disabled={exporting} onClick={onClose}>
          {t.cancelAction}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-default-action
          data-testid="book-export-confirm-btn"
          disabled={exporting || photoCount === 0}
          onClick={() =>
            onConfirm({
              title: title.trim() || defaultTitle,
              subtitle,
              layout,
              theme,
              sortChronologically,
            })
          }
        >
          {exporting ? t.exportBookGenerating : t.exportBookConfirmButton}
        </button>
      </div>
    </Dialog>
  );
}
