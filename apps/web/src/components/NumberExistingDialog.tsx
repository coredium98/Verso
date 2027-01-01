import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n";
import type { NumberExistingPreviewDTO } from "../types/domain";
import { Dialog } from "./Dialog";

interface NumberExistingDialogProps {
  preview: NumberExistingPreviewDTO;
  fromAutoOffer?: boolean;
  t: TranslationCatalog;
  onCancel: () => void;
  onConfirm: () => void;
}

export function NumberExistingDialog({
  preview,
  fromAutoOffer,
  t,
  onCancel,
  onConfirm,
}: NumberExistingDialogProps) {
  const title = fromAutoOffer ? t.numberExistingAutoTitle : t.numberExistingTitle;
  return (
    <Dialog title={title} className="alert-dialog trim-dialog" onClose={onCancel}>
      <div>
        <h2 className="alert-title">{title}</h2>
        <p className="alert-body" style={{ marginTop: "3px" }}>
          {fill(t.numberExistingSummary, {
            files: preview.totalFiles,
            folders: preview.affectedDirectories,
          })}
        </p>
      </div>
      {preview.samples.length > 0 && (
        <div className="diff-preview-list">
          {preview.samples.slice(0, 5).map((sample) => (
            <div key={sample.originalFilename} className="diff-preview-row">
              <span className="diff-old">{sample.originalFilename}</span>
              <span className="diff-arrow">→</span>
              <span className="diff-new">{sample.newFilename}</span>
            </div>
          ))}
        </div>
      )}
      <div className="alert-buttons">
        <button type="button" className="btn" onClick={onCancel}>
          {t.cancelAction}
        </button>
        <button type="button" className="btn btn-primary" data-default-action onClick={onConfirm}>
          {t.numberExistingConfirmButton} ({preview.totalFiles})
        </button>
      </div>
    </Dialog>
  );
}
