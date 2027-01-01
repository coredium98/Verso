import { useState } from "react";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { DuplicateScanGroupDTO, UILanguage } from "../types/domain";
import { detailsLostWithout, describeCopy, describeDetail } from "../utils/duplicates";
import { buildThumbUrl } from "../utils/thumbUrl";
import { Dialog } from "./Dialog";
import { SfIcon } from "./SfIcons";

interface DuplicatesDialogProps {
  group: DuplicateScanGroupDTO;
  busy: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  /** Receives the photos that the person does not keep. */
  onConfirm: (filePaths: string[]) => void;
  onClose: () => void;
}

/** Photos that look the same, side by side. Nothing goes away before the person chose. */
export function DuplicatesDialog({
  group: { members },
  busy,
  language,
  t,
  onConfirm,
  onClose,
}: DuplicatesDialogProps) {
  const [kept, setKept] = useState<Set<string>>(
    () =>
      new Set(members.filter((copy) => copy.isRecommendedMaster).map(({ filePath }) => filePath)),
  );
  const others = members.filter(({ filePath }) => !kept.has(filePath));
  const canConfirm = others.length > 0 && others.length < members.length;
  const lost = detailsLostWithout(others, members);

  const keep = (filePath: string, isKept: boolean) =>
    setKept((current) => {
      const next = new Set(current);
      if (isKept) next.add(filePath);
      else next.delete(filePath);
      return next;
    });

  return (
    <Dialog
      title={t.duplicatesKeepTitle}
      className="alert-dialog duplicates-dialog"
      testID="duplicates-dialog"
      busy={busy}
      onClose={onClose}
    >
      <h2 className="alert-title">{t.duplicatesKeepTitle}</h2>
      <p className="muted-note">{t.duplicatesKeepNote}</p>
      <div className={`duplicates-copies ${members.length === 2 ? "is-pair" : ""}`}>
        {members.map((copy) => {
          const { filePath, filename, modifiedAtUnixMs, isRecommendedMaster, details } = copy;
          const isKept = kept.has(filePath);
          return (
            <label key={filePath} className={`duplicates-copy ${isKept ? "" : "is-leaving"}`}>
              <img src={buildThumbUrl(filePath, 480, { mtime: modifiedAtUnixMs })} alt="" />
              <span className="checkbox-label">
                <input
                  type="checkbox"
                  aria-label={fill(t.duplicatesKeepPhoto, { name: filename })}
                  checked={isKept}
                  disabled={busy}
                  onChange={({ target }) => keep(filePath, target.checked)}
                />
                <strong className="duplicates-name" title={filename}>
                  {filename}
                </strong>
              </span>
              {isRecommendedMaster && (
                <span className="duplicates-best">
                  <SfIcon name="checkmark" size={12} /> {t.overviewDuplicateMasterBadge}
                </span>
              )}
              <span className="form-row-hint">{describeCopy(copy, language, t)}</span>
              {details.length > 0 && (
                <span className="form-row-hint">
                  {details.map((detail) => describeDetail(detail, language)).join(" · ")}
                </span>
              )}
            </label>
          );
        })}
      </div>
      {canConfirm && lost.length > 0 && (
        <p className="dialog-error" role="status">
          {fill(t.duplicatesLostDetails, {
            details: lost.map((detail) => describeDetail(detail, language)).join(", "),
          })}
        </p>
      )}
      <div className="alert-buttons">
        <button type="button" className="btn" disabled={busy} onClick={onClose}>
          {t.cancelAction}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-default-action
          disabled={busy || !canConfirm}
          onClick={() => onConfirm(others.map(({ filePath }) => filePath))}
        >
          {fill(t.duplicatesTrashAction, { count: canConfirm ? others.length : 0 })}
        </button>
      </div>
    </Dialog>
  );
}
