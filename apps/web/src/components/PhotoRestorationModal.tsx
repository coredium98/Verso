import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import { colorCastLabel } from "../utils/colorCast";
import type { TranslationCatalog } from "../i18n/types";
import type {
  MediaMetadataDTO,
  PhotoRestorationPreviewDTO,
  SaveRestoredCopyResultDTO,
} from "../types/domain";
import { Dialog } from "./Dialog";
import { SfIcon } from "./SfIcons";
import { errorMessage } from "../utils/errors";
import { useScopedState } from "../hooks/useScopedState";

interface PhotoRestorationModalProps {
  photo: MediaMetadataDTO;
  t: TranslationCatalog;
  onClose: () => void;
  onSavedCopy: (result: SaveRestoredCopyResultDTO) => void;
  onError: (message: string) => void;
}

export function PhotoRestorationModal({
  photo,
  t,
  onClose,
  onSavedCopy,
  onError,
}: PhotoRestorationModalProps) {
  const [strength, setStrength] = useState(0.75);
  const [splitPct, setSplitPct] = useState(50);
  const [preview, setPreview] = useState<PhotoRestorationPreviewDTO | null>(null);
  const [isReady, setIsReady] = useScopedState(`${photo.filePath}::${strength}`, false);
  const loading = !isReady;
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void versoBridge
        .invoke("previewPhotoRestoration", { filePath: photo.filePath, strength })
        .then((res) => {
          if (!cancelled) {
            setPreview(res);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            onError(errorMessage(err));
          }
        })
        .finally(() => {
          if (!cancelled) setIsReady(true);
        });
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [photo.filePath, strength, onError, setIsReady]);

  const handleSaveCopy = async () => {
    setSaving(true);
    try {
      const res = await versoBridge.invoke("saveRestoredPhotoCopy", {
        filePath: photo.filePath,
        strength,
      });
      onSavedCopy(res);
      onClose();
    } catch (err: unknown) {
      onError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      title={t.restoreModalTitle}
      className="modal-sheet restore-modal"
      busy={saving}
      onClose={onClose}
    >
      <div className="settings-modal-header">
        <div className="settings-modal-title-row">
          <SfIcon name="sparkles" size={18} />
          <h2>{t.restoreModalTitle}</h2>
        </div>
      </div>

      <div className="restore-modal-body">
        <div className="restore-meta-row">
          <span className="meta-muted">{t.restoreModalSubtitle}</span>
          {preview && (
            <span className="restore-cast-badge" data-testid="restore-cast-badge">
              {colorCastLabel(preview.detectedCast, t)}
            </span>
          )}
        </div>

        <div className="restore-compare-stage">
          {preview && preview.beforeDataUrl && preview.afterDataUrl ? (
            <>
              <img
                src={preview.afterDataUrl}
                alt={t.restoreAfterLabel}
                className="restore-compare-img"
              />
              <div
                className="restore-compare-before-wrap"
                style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
              >
                <img
                  src={preview.beforeDataUrl}
                  alt={t.restoreBeforeLabel}
                  className="restore-compare-img"
                />
              </div>
              <div className="restore-compare-divider" style={{ left: `${splitPct}%` }} />
              <span className="restore-corner-pill is-left">{t.restoreBeforeLabel}</span>
              <span className="restore-corner-pill is-right">{t.restoreAfterLabel}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={splitPct}
                aria-label={t.compareSplitLabel}
                className="restore-split-range"
                onChange={(e) => setSplitPct(Number(e.target.value))}
              />
            </>
          ) : (
            <div className="studio-empty">{loading ? "…" : photo.filename}</div>
          )}
        </div>

        <div className="restore-controls-row">
          <label className="restore-strength-label">
            <span>
              {t.restoreStrengthLabel} ({Math.round(strength * 100)} %)
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(strength * 100)}
              data-testid="restore-strength-slider"
              onChange={(e) => setStrength(Number(e.target.value) / 100)}
            />
          </label>
        </div>
      </div>

      <div className="dialog-footer">
        <button type="button" className="btn btn-secondary" disabled={saving} onClick={onClose}>
          {t.cancelAction}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-default-action
          data-testid="restore-save-copy-btn"
          disabled={saving || loading || !preview}
          onClick={() => void handleSaveCopy()}
        >
          {saving ? t.restoreSavingLabel : t.restoreSaveCopyButton}
        </button>
      </div>
    </Dialog>
  );
}
