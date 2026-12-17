import { useState } from "react";
import type { TranslationCatalog } from "../i18n";
import type { CapitalizationPreviewDTO, UILanguage } from "../types/domain";

interface CapitalizeFoldersDialogProps {
  preview: CapitalizationPreviewDTO;
  fromAutoOffer?: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  onCancel: () => void;
  onConfirm: (syncFilenames: boolean) => void;
}

export function CapitalizeFoldersDialog({
  preview,
  fromAutoOffer,
  language,
  t,
  onCancel,
  onConfirm,
}: CapitalizeFoldersDialogProps) {
  const [syncFilenames, setSyncFilenames] = useState(true);

  return (
    <div
      className="alert-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cap-dialog-title"
      onClick={onCancel}
    >
      <div className="alert-dialog trim-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="series-dialog-header">
          <div>
            <h2 id="cap-dialog-title" className="alert-title">
              {fromAutoOffer ? t.capitalizeFoldersAutoTitle : t.capitalizeFoldersTitle}
            </h2>
            <p className="alert-body" style={{ marginTop: "3px" }}>
              {preview.totalFolders > 0
                ? language === "en"
                  ? `${preview.totalFolders} subfolder(s) start with a lowercase letter${preview.totalFiles > 0 ? ` (${preview.totalFiles} matching file(s) inside)` : ""}.`
                  : `${preview.totalFolders} sous-dossier(s) commencent par une minuscule${preview.totalFiles > 0 ? ` (${preview.totalFiles} fichier(s) correspondant(s) à l'intérieur)` : ""}.`
                : language === "en"
                  ? `${preview.totalFiles} file(s) use lowercase casing that does not match their capitalized folder name.`
                  : `${preview.totalFiles} fichier(s) commencent par une minuscule alors que leur dossier est déjà en majuscule.`}
            </p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={onCancel}>
            ✕
          </button>
        </div>

        <div className="grouped-tray">
          {preview.totalFolders > 0 && (
            <div className="trim-category-block">
              <span className="trim-category-title">
                {t.capitalizeFoldersSectionLabel}{" "}
                <span className="trim-category-count">({preview.totalFolders})</span>
              </span>
              <div className="diff-preview-list">
                {preview.folderSamples.map((sample) => (
                  <div key={sample.original} className="diff-preview-row">
                    <span className="diff-old">{sample.original}</span>
                    <span className="diff-arrow">→</span>
                    <span className="diff-new">{sample.capitalized}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {preview.totalFiles > 0 && (
            <div className="trim-category-block">
              {preview.totalFolders > 0 ? (
                <label className="trim-category-header">
                  <input
                    type="checkbox"
                    checked={syncFilenames}
                    onChange={(e) => setSyncFilenames(e.target.checked)}
                  />
                  <div className="trim-category-copy">
                    <span className="trim-category-title">
                      {t.capitalizeSyncFilesLabel}{" "}
                      <span className="trim-category-count">({preview.totalFiles})</span>
                    </span>
                    <span className="form-row-hint">{t.capitalizeSyncFilesHint}</span>
                  </div>
                </label>
              ) : (
                <span className="trim-category-title">
                  {t.capitalizeFilesSectionLabel}{" "}
                  <span className="trim-category-count">({preview.totalFiles})</span>
                </span>
              )}

              <div className={`diff-preview-list ${syncFilenames ? "" : "is-dimmed"}`}>
                {preview.fileSamples.map((sample) => (
                  <div key={sample.original} className="diff-preview-row">
                    <span className="diff-old">{sample.original}</span>
                    <span className="diff-arrow">→</span>
                    <span className="diff-new">{sample.capitalized}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="alert-buttons">
          <button type="button" className="btn" onClick={onCancel}>
            {t.cancelAction}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onConfirm(syncFilenames)}
          >
            {t.capitalizeFoldersConfirmButton} (
            {preview.totalFolders > 0 ? preview.totalFolders : preview.totalFiles})
          </button>
        </div>
      </div>
    </div>
  );
}
