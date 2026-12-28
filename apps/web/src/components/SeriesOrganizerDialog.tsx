import { useAction } from "../hooks/useAction";
import { DialogError } from "./DialogError";
import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { TranslationCatalog } from "../i18n";
import type {
  DetectedSeriesDTO,
  DiscoveredSubfolderDTO,
  FolderRuleDTO,
  SeriesActionPayload,
  SeriesActionPreviewDTO,
} from "../types/domain";
import { Dialog } from "./Dialog";

interface SeriesOrganizerDialogProps {
  rule: FolderRuleDTO;
  subfolder: DiscoveredSubfolderDTO;
  t: TranslationCatalog;
  onClose: () => void;
  onSelectActiveSeries: (prefix: string) => void;
  onExecuted: () => void;
}

export function SeriesOrganizerDialog({
  rule,
  subfolder,
  t,
  onClose,
  onSelectActiveSeries,
  onExecuted,
}: SeriesOrganizerDialogProps) {
  const seriesList = subfolder.detectedSeries ?? [];
  const [renamingSeries, setRenamingSeries] = useState<DetectedSeriesDTO | null>(null);
  const [renameTarget, setRenameTarget] = useState("");
  const [renamePreview, setRenamePreview] = useState<SeriesActionPreviewDTO | null>(null);

  const [combineTarget, setCombineTarget] = useState(
    seriesList[0]?.prefix || subfolder.effectivePrefix || subfolder.folderName,
  );
  const [combinePreview, setCombinePreview] = useState<SeriesActionPreviewDTO | null>(null);
  const { running, error, run } = useAction<"apply">();
  const busy = running !== null;

  // Live preview when renaming a single series
  useEffect(() => {
    if (!renamingSeries || !renameTarget.trim()) {
      setRenamePreview(null);
      return;
    }
    let cancelled = false;
    void versoBridge
      .invoke("previewSeriesAction", {
        ruleID: rule.id,
        relativeSubfolderPath: subfolder.relativePath,
        mode: "rename",
        sourcePrefix: renamingSeries.prefix,
        sourceSeparator: renamingSeries.separator,
        targetPrefix: renameTarget.trim(),
      })
      .then((res) => {
        if (!cancelled) setRenamePreview(res);
      })
      .catch(() => {
        if (!cancelled) setRenamePreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [renamingSeries, renameTarget, rule.id, subfolder.relativePath]);

  // Live preview when combining all series
  useEffect(() => {
    if (seriesList.length < 2 || !combineTarget.trim()) {
      setCombinePreview(null);
      return;
    }
    let cancelled = false;
    void versoBridge
      .invoke("previewSeriesAction", {
        ruleID: rule.id,
        relativeSubfolderPath: subfolder.relativePath,
        mode: "combine",
        targetPrefix: combineTarget.trim(),
      })
      .then((res) => {
        if (!cancelled) setCombinePreview(res);
      })
      .catch(() => {
        if (!cancelled) setCombinePreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [combineTarget, rule.id, seriesList.length, subfolder.relativePath]);

  const execute = (change: Omit<SeriesActionPayload, "ruleID" | "relativeSubfolderPath">) =>
    run("apply", async () => {
      await versoBridge.invoke("executeSeriesAction", {
        ruleID: rule.id,
        relativeSubfolderPath: subfolder.relativePath,
        ...change,
      });
      setRenamingSeries(null);
      onExecuted();
    });

  const applyRename = () => {
    const targetPrefix = renameTarget.trim();
    if (!renamingSeries || !targetPrefix) return;
    const { prefix: sourcePrefix, separator: sourceSeparator } = renamingSeries;
    void execute({ mode: "rename", sourcePrefix, sourceSeparator, targetPrefix });
  };

  const applyCombine = () => {
    const targetPrefix = combineTarget.trim();
    if (targetPrefix) void execute({ mode: "combine", targetPrefix });
  };

  return (
    <Dialog title={subfolder.relativePath} className="alert-dialog series-dialog" onClose={onClose}>
      <div className="series-dialog-header">
        <div>
          <h2 className="alert-title">{subfolder.relativePath}</h2>
          <p className="alert-body" style={{ marginTop: "3px" }}>
            {t.seriesDialogSubtitle}
          </p>
        </div>
      </div>

      <div className="grouped-tray">
        {seriesList.map((s) => {
          const isActive = s.prefix.toLowerCase() === subfolder.effectivePrefix.toLowerCase();
          const isEditingThis =
            renamingSeries?.prefix === s.prefix && renamingSeries?.separator === s.separator;

          return (
            <div key={`${s.prefix}-${s.separator}`} className="series-item-block">
              <div className="series-item-row">
                <div className="series-item-info">
                  <span className="series-item-name">{s.prefix}</span>
                  <span className="series-item-meta">
                    {s.fileCount} · #{s.minNumber} → #{s.maxNumber}
                  </span>
                </div>
                <div className="series-item-actions">
                  {isActive ? (
                    <span className="series-active-tag">{t.seriesActiveBadge}</span>
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() => {
                        onSelectActiveSeries(s.prefix);
                        onClose();
                      }}
                    >
                      {t.seriesContinueAction}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-quiet"
                    disabled={busy}
                    onClick={() => {
                      if (isEditingThis) {
                        setRenamingSeries(null);
                      } else {
                        setRenamingSeries(s);
                        setRenameTarget(s.prefix);
                      }
                    }}
                  >
                    {t.seriesRenameAction}
                  </button>
                </div>
              </div>

              {isEditingThis && (
                <div className="series-inline-panel">
                  <div className="series-inline-controls">
                    <input
                      type="text"
                      className="input-field is-mono"
                      style={{ flex: 1 }}
                      value={renameTarget}
                      placeholder={t.seriesNewNamePlaceholder}
                      onChange={(e) => setRenameTarget(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && renamePreview && renamePreview.totalFiles > 0) {
                          applyRename();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy || !renamePreview || renamePreview.totalFiles === 0}
                      onClick={() => applyRename()}
                    >
                      {t.seriesApplyRenameAction}
                      {renamePreview && renamePreview.totalFiles > 0
                        ? ` (${renamePreview.totalFiles})`
                        : ""}
                    </button>
                  </div>
                  {renamePreview && renamePreview.samples.length > 0 && (
                    <div className="diff-preview-list">
                      {renamePreview.samples.slice(0, 3).map((sample) => (
                        <div key={sample.originalFilename} className="diff-preview-row">
                          <span className="diff-old">{sample.originalFilename}</span>
                          <span className="diff-arrow">→</span>
                          <span className="diff-new">{sample.newFilename}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {seriesList.length >= 2 && (
        <div className="series-combine-box">
          <div className="form-row-label">
            <span className="form-row-title">{t.seriesCombineHeading}</span>
            <span className="form-row-hint">{t.seriesCombineHint}</span>
          </div>
          <div className="series-inline-controls">
            <input
              type="text"
              className="input-field is-mono"
              style={{ flex: 1 }}
              value={combineTarget}
              placeholder={subfolder.folderName}
              onChange={(e) => setCombineTarget(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !combinePreview || combinePreview.totalFiles === 0}
              onClick={() => applyCombine()}
            >
              {t.seriesCombineAction}
              {combinePreview && combinePreview.totalFiles > 0
                ? ` (${combinePreview.totalFiles})`
                : ""}
            </button>
          </div>
          {combinePreview && combinePreview.samples.length > 0 && (
            <div className="diff-preview-list">
              {combinePreview.samples.slice(0, 3).map((sample) => (
                <div key={sample.originalFilename} className="diff-preview-row">
                  <span className="diff-old">{sample.originalFilename}</span>
                  <span className="diff-arrow">→</span>
                  <span className="diff-new">{sample.newFilename}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <DialogError message={error} />

      <div className="alert-buttons">
        <button type="button" className="btn" onClick={onClose}>
          {t.closeAction}
        </button>
      </div>
    </Dialog>
  );
}
