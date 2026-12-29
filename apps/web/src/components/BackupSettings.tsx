import { useBackup } from "../hooks/useBackup";
import type { TranslationCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { BackupProgressDTO, BackupStatusDTO, UILanguage } from "../types/domain";
import { formatNumber } from "../utils/format";
import { DialogError } from "./DialogError";

interface BackupSettingsProps {
  t: TranslationCatalog;
  language: UILanguage;
}

function progressTitle(progress: BackupProgressDTO, t: TranslationCatalog, language: UILanguage) {
  if (progress.isStopping) return t.backupStopping;
  if (progress.totalCount === 0) return t.backupPreparing;
  return fill(progress.isChecking ? t.backupChecking : t.backupCopying, {
    done: formatNumber(progress.doneCount, language),
    total: formatNumber(progress.totalCount, language),
  });
}

function summary(status: BackupStatusDTO, t: TranslationCatalog, language: UILanguage) {
  if (!status.completedAt) return t.backupNever;
  const format = new Intl.DateTimeFormat(language, { dateStyle: "long", timeStyle: "short" });
  return fill(t.backupDone, {
    date: format.format(new Date(status.completedAt)),
    count: formatNumber(status.safeCount, language),
  });
}

interface OptionRowProps {
  label: string;
  note: string;
  isOn: boolean;
  onChange: (isOn: boolean) => void;
}

function OptionRow({ label, note, isOn, onChange }: OptionRowProps) {
  return (
    <div className="settings-row">
      <div className="settings-version-block">
        <span className="settings-row-label">{label}</span>
        <span className="meta-muted">{note}</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={isOn}
        aria-label={label}
        className="mac-switch"
        onClick={() => onChange(!isOn)}
      >
        <span className="mac-switch-thumb" />
      </button>
    </div>
  );
}

/** Where the backup goes, how far it is, and what it could not do. The Mac app has its own. */
export function BackupSettings({ t, language }: BackupSettingsProps) {
  const { status, error, isBusy, chooseFolder, start, stop, setOptions } = useBackup();
  const progress = status?.progress;
  // An empty file has no bytes to count.
  const done = progress ? progress.doneBytes / Math.max(progress.totalBytes, 1) : 0;

  return (
    <>
      <div className="settings-row">
        <div className="settings-version-block">
          <span className="settings-row-label">{t.backupLabel}</span>
          <span className="meta-muted">{t.backupNote}</span>
          {status?.folder && <span className="meta-muted backup-path">{status.folder}</span>}
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={isBusy || Boolean(progress)}
          onClick={() => void chooseFolder()}
        >
          {status?.folder ? t.backupChange : t.backupChoose}
        </button>
      </div>

      {status?.folder && progress && (
        <div className="settings-row">
          <div className="settings-version-block backup-progress">
            <span className="settings-row-label" role="status">
              {progressTitle(progress, t, language)}
            </span>
            <progress
              aria-label={t.backupLabel}
              value={progress.totalCount > 0 ? done : undefined}
            />
            <span className="meta-muted backup-path">{progress.currentFilename}</span>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={progress.isStopping}
            onClick={() => void stop()}
          >
            {t.backupStop}
          </button>
        </div>
      )}

      {status?.folder && !progress && (
        <div className="settings-row">
          <div className="settings-version-block">
            {!status.isConnected && (
              <span className="settings-row-label">{t.backupDisconnected}</span>
            )}
            <span className="meta-muted" data-testid="backup-summary">
              {summary(status, t, language)}
            </span>
          </div>
          <div className="backup-actions">
            {status.completedAt && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isBusy || !status.isConnected}
                onClick={() => void start(true)}
              >
                {t.backupCheck}
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={isBusy || !status.isConnected}
              onClick={() => void start(false)}
            >
              {t.backupStart}
            </button>
          </div>
        </div>
      )}

      {status?.notices.map((notice) =>
        notice.files.length > 0 ? (
          <details key={notice.text} className="settings-update-status backup-notice">
            <summary>{notice.text}</summary>
            <ul>
              {notice.files.map((file) => (
                <li key={file}>{file}</li>
              ))}
            </ul>
          </details>
        ) : (
          <div key={notice.text} className="settings-update-status">
            {notice.text}
          </div>
        ),
      )}
      {status?.folder && (
        <>
          <OptionRow
            label={t.backupAutomatic}
            note={t.backupAutomaticNote}
            isOn={status.isAutomatic}
            onChange={(isAutomatic) =>
              void setOptions({ isAutomatic, includesCloud: status.includesCloud })
            }
          />
          <OptionRow
            label={t.backupCloud}
            note={t.backupCloudNote}
            isOn={status.includesCloud}
            onChange={(includesCloud) =>
              void setOptions({ isAutomatic: status.isAutomatic, includesCloud })
            }
          />
        </>
      )}
      <DialogError message={error} />
    </>
  );
}
