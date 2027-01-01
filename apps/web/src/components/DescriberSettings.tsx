import { useDescriber, type Describer } from "../hooks/useDescriber";
import type { TranslationCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { DescriberStatusDTO, UILanguage } from "../types/domain";
import { formatBytes } from "../utils/format";
import { DialogError } from "./DialogError";

interface DescriberProps {
  t: TranslationCatalog;
  language: UILanguage;
}

const progressText = (status: DescriberStatusDTO, { t, language }: DescriberProps) =>
  fill(t.describerProgress, {
    done: formatBytes(status.downloadedBytes, language),
    total: formatBytes(status.sizeBytes, language),
  });

/** How far the download is. The same in the panel of a photo and in the settings. */
export function DescriberDownload({
  describer,
  status,
  t,
  language,
}: DescriberProps & { describer: Describer; status: DescriberStatusDTO }) {
  return (
    <div className="settings-row">
      <div className="settings-version-block backup-progress">
        <progress
          aria-label={t.describerLabel}
          value={status.downloadedBytes}
          max={status.sizeBytes}
        />
        <span className="meta-muted">{progressText(status, { t, language })}</span>
      </div>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={describer.isBusy}
        onClick={() => void describer.stopDownload()}
      >
        {t.describerStop}
      </button>
    </div>
  );
}

/** Where the model that describes photos is downloaded, and removed. The Mac app has its own. */
export function DescriberSettings({ t, language }: DescriberProps) {
  const describer = useDescriber();
  const { status, isBusy } = describer;
  if (!status?.isAvailable) return null;
  const isStarted = status.downloadedBytes > 0;

  return (
    <>
      <div className="settings-row">
        <div className="settings-version-block">
          <span className="settings-row-label">{t.describerLabel}</span>
          <span className="meta-muted">
            {fill(t.describerNote, { size: formatBytes(status.sizeBytes, language) })}
          </span>
          {isStarted && !status.isInstalled && !status.isDownloading && (
            <span className="meta-muted">{progressText(status, { t, language })}</span>
          )}
        </div>
        {!status.isDownloading && (
          <div className="backup-actions">
            {(status.isInstalled || isStarted) && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isBusy}
                onClick={() => void describer.remove()}
              >
                {t.describerRemove}
              </button>
            )}
            {!status.isInstalled && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isBusy}
                onClick={() => void describer.download()}
              >
                {isStarted ? t.describerContinue : t.describerDownload}
              </button>
            )}
          </div>
        )}
      </div>
      {status.isDownloading && (
        <DescriberDownload describer={describer} status={status} t={t} language={language} />
      )}
      <DialogError message={describer.problem} />
    </>
  );
}
