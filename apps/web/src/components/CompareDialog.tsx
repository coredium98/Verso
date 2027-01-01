import { useState } from "react";
import type { TranslationCatalog } from "../i18n/types";
import type { DuplicateScanMemberDTO, UILanguage } from "../types/domain";
import { describeCopy } from "../utils/duplicates";
import { buildThumbUrl } from "../utils/thumbUrl";
import { Dialog } from "./Dialog";

interface CompareDialogProps {
  copies: DuplicateScanMemberDTO[];
  /** The path of the copy to show first. */
  first: string;
  language: UILanguage;
  t: TranslationCatalog;
  onClose: () => void;
}

/** Copies in large, one in the place of the other: what is different stands out. */
export function CompareDialog({ copies, first, language, t, onClose }: CompareDialogProps) {
  const [at, setAt] = useState(() => copies.findIndex(({ filePath }) => filePath === first));
  const copy = copies[at];
  const go = (step: number) => setAt((now) => (now + step + copies.length) % copies.length);
  return (
    <Dialog title={copy.filename} className="compare-dialog" testID="compare" onClose={onClose}>
      <div
        className="compare-stage"
        onKeyDown={({ key }) => {
          if (key === "ArrowLeft") go(-1);
          if (key === "ArrowRight") go(1);
        }}
      >
        <button
          type="button"
          className="loupe-nav-btn is-prev"
          aria-label={t.previousPhotoAction}
          onClick={() => go(-1)}
        >
          ‹
        </button>
        {/* All of them are there: the next one shows without a blink. */}
        {copies.map(({ filePath, filename, modifiedAtUnixMs }, place) => (
          <img
            key={filePath}
            src={buildThumbUrl(filePath, 1024, { mtime: modifiedAtUnixMs })}
            alt={filename}
            hidden={place !== at}
          />
        ))}
        <button
          type="button"
          className="loupe-nav-btn is-next"
          aria-label={t.nextPhotoAction}
          autoFocus
          onClick={() => go(1)}
        >
          ›
        </button>
      </div>
      <div className="compare-footer">
        <div className="compare-name" role="status">
          <strong>{copy.filename}</strong>
          <span className="form-row-hint">{describeCopy(copy, language, t)}</span>
        </div>
        <button type="button" className="btn" onClick={onClose}>
          {t.closeAction}
        </button>
      </div>
    </Dialog>
  );
}
