import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { TranslationCatalog } from "../i18n";
import type {
  UILanguage,
  WhitespaceCategorySummaryDTO,
  WhitespaceCleanupPreviewDTO,
  WhitespaceIssueKind,
} from "../types/domain";

interface WhitespaceCleanupDialogProps {
  ruleID: string;
  relativeSubfolderPath?: string | null;
  initialPreview: WhitespaceCleanupPreviewDTO;
  fromAutoOffer?: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  onCancel: () => void;
  onConfirm: (selectedKinds: WhitespaceIssueKind[]) => void;
}

function renderHighlightedOriginal(filename: string, kind: WhitespaceIssueKind) {
  if (kind === "leading") {
    const match = /^(\s+)(.*)$/s.exec(filename);
    if (!match) return filename;
    return (
      <>
        <mark className="space-mark">{match[1].replace(/ /g, "·").replace(/\t/g, "⇥")}</mark>
        {match[2]}
      </>
    );
  }

  if (kind === "trailing") {
    const dotIdx = filename.lastIndexOf(".");
    const hasExt = dotIdx > 0;
    const stem = hasExt ? filename.slice(0, dotIdx) : filename;
    const extPart = hasExt ? filename.slice(dotIdx) : "";
    const match = /^(.*?)(\s+)$/s.exec(stem);
    if (!match) return filename;
    return (
      <>
        {match[1]}
        <mark className="space-mark">{match[2].replace(/ /g, "·").replace(/\t/g, "⇥")}</mark>
        {extPart}
      </>
    );
  }

  // doubleSpaces: keep the first space of every 2+ run normal, highlight the extra removed spaces.
  const parts: React.ReactNode[] = [];
  const regex = /( {2,}|\t+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(filename)) !== null) {
    if (match.index > lastIndex) {
      parts.push(filename.slice(lastIndex, match.index));
    }
    const run = match[0];
    if (run.startsWith(" ")) {
      parts.push(" ");
      parts.push(
        <mark key={`sp-${keyIdx++}`} className="space-mark">
          {"·".repeat(run.length - 1)}
        </mark>,
      );
    } else {
      parts.push(
        <mark key={`sp-${keyIdx++}`} className="space-mark">
          {"⇥".repeat(run.length)}
        </mark>,
      );
    }
    lastIndex = match.index + run.length;
  }

  if (lastIndex < filename.length) {
    parts.push(filename.slice(lastIndex));
  }
  return parts.length > 0 ? <>{parts}</> : filename;
}

export function WhitespaceCleanupDialog({
  ruleID,
  relativeSubfolderPath,
  initialPreview,
  fromAutoOffer,
  language,
  t,
  onCancel,
  onConfirm,
}: WhitespaceCleanupDialogProps) {
  const categories = initialPreview.categories ?? [];
  const [selectedKinds, setSelectedKinds] = useState<WhitespaceIssueKind[]>(() =>
    categories.length > 0 ? categories.map((c) => c.kind) : ["leading", "trailing", "doubleSpaces"],
  );
  const [liveCount, setLiveCount] = useState(initialPreview.totalFiles);

  useEffect(() => {
    if (selectedKinds.length === 0) {
      setLiveCount(0);
      return;
    }
    if (selectedKinds.length === categories.length) {
      setLiveCount(initialPreview.totalFiles);
      return;
    }
    let cancelled = false;
    void versoBridge
      .invoke("previewWhitespaceCleanup", {
        ruleID,
        relativeSubfolderPath: relativeSubfolderPath ?? null,
        kinds: selectedKinds,
      })
      .then((res) => {
        if (!cancelled) setLiveCount(res.totalFiles);
      })
      .catch(() => {
        // Keep previous count if preview refresh fails
      });
    return () => {
      cancelled = true;
    };
  }, [categories.length, initialPreview.totalFiles, relativeSubfolderPath, ruleID, selectedKinds]);

  const toggleKind = (kind: WhitespaceIssueKind) => {
    setSelectedKinds((prev) =>
      prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind],
    );
  };

  const getCategoryCopy = (cat: WhitespaceCategorySummaryDTO) => {
    switch (cat.kind) {
      case "leading":
        return { title: t.trimKindLeadingTitle, hint: t.trimKindLeadingHint };
      case "trailing":
        return { title: t.trimKindTrailingTitle, hint: t.trimKindTrailingHint };
      case "doubleSpaces":
        return { title: t.trimKindDoubleTitle, hint: t.trimKindDoubleHint };
    }
  };

  return (
    <div
      className="alert-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trim-dialog-title"
      onClick={onCancel}
    >
      <div className="alert-dialog trim-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="series-dialog-header">
          <div>
            <h2 id="trim-dialog-title" className="alert-title">
              {fromAutoOffer ? t.trimSpacesAutoOfferTitle : t.trimSpacesConfirmTitle}
            </h2>
            <p className="alert-body" style={{ marginTop: "3px" }}>
              {language === "en"
                ? `${initialPreview.totalFiles} file(s) across ${initialPreview.affectedDirectories} folder(s). Choose what to clean:`
                : `${initialPreview.totalFiles} fichier(s) dans ${initialPreview.affectedDirectories} dossier(s). Choisis ce que tu veux nettoyer :`}
            </p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={onCancel}>
            ✕
          </button>
        </div>

        <div className="grouped-tray">
          {categories.map((cat) => {
            const copy = getCategoryCopy(cat);
            const checked = selectedKinds.includes(cat.kind);
            return (
              <div key={cat.kind} className="trim-category-block">
                <label className="trim-category-header">
                  <input type="checkbox" checked={checked} onChange={() => toggleKind(cat.kind)} />
                  <div className="trim-category-copy">
                    <span className="trim-category-title">
                      {copy.title} <span className="trim-category-count">({cat.fileCount})</span>
                    </span>
                    <span className="form-row-hint">{copy.hint}</span>
                  </div>
                </label>

                <div className={`trim-example-box ${checked ? "" : "is-dimmed"}`}>
                  <div className="trim-example-line">
                    <span className="trim-example-label">{t.diffBeforeLabel}</span>
                    <span className="diff-old">
                      {renderHighlightedOriginal(cat.sample.originalFilename, cat.kind)}
                    </span>
                  </div>
                  <div className="trim-example-line">
                    <span className="trim-example-label">{t.diffAfterLabel}</span>
                    <span className="diff-new">{cat.sample.cleanedFilename}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="alert-buttons">
          <button type="button" className="btn" onClick={onCancel}>
            {t.cancelAction}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={selectedKinds.length === 0 || liveCount === 0}
            onClick={() => onConfirm(selectedKinds)}
          >
            {t.trimSpacesConfirmButton} ({liveCount})
          </button>
        </div>
      </div>
    </div>
  );
}
