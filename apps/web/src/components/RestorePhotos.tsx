import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { TranslationCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { LostMomentDTO, LostPhotosDTO, UILanguage } from "../types/domain";
import { errorMessage } from "../utils/errors";
import { formatNumber } from "../utils/format";
import { DialogError } from "./DialogError";

interface RestorePhotosProps {
  t: TranslationCatalog;
  language: UILanguage;
  isBusy: boolean;
  onRestore: (moments: string[]) => void;
  onRestoreSettings: () => void;
  onRestoreEverything: () => void;
}

/** The photos of the backup that are not in the watched folders anymore. The person chooses. */
export function RestorePhotos({
  t,
  language,
  isBusy,
  onRestore,
  onRestoreSettings,
  onRestoreEverything,
}: RestorePhotosProps) {
  const [lost, setLost] = useState<LostPhotosDTO | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isClosed = false;
    versoBridge.invoke("findLostPhotos").then(
      (found) => {
        if (isClosed) return;
        setLost(found);
        const sure = found.moments.slice(0, 1).filter((moment) => !moment.isUncertain);
        setChosen(new Set(sure.map((moment) => moment.id)));
      },
      (failure: unknown) => {
        if (!isClosed) setError(errorMessage(failure));
      },
    );
    return () => {
      isClosed = true;
    };
  }, []);

  const title = (moment: LostMomentDTO) => {
    const count = formatNumber(moment.count, language);
    if (moment.isUncertain) return fill(t.restoreUncertain, { count });
    if (!moment.date) return fill(t.restoreSinceLatest, { count });
    const format = new Intl.DateTimeFormat(language, { dateStyle: "long", timeStyle: "short" });
    return fill(t.restoreBefore, { date: format.format(new Date(moment.date)), count });
  };

  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  };

  const moments = lost?.moments ?? [];
  const wanted = moments.filter((moment) => chosen.has(moment.id));
  const count = wanted.reduce((sum, moment) => sum + moment.count, 0);
  const earlierFolder = lost?.earlierFolder;

  return (
    <section className="settings-update-status restore-photos" aria-label={t.restoreTitle}>
      <span className="settings-row-label">{t.restoreTitle}</span>
      <span className="meta-muted">{t.restoreNote}</span>
      {!lost && !error && <span role="status">{t.restoreLooking}</span>}
      {lost && moments.length === 0 && <span role="status">{t.restoreNothing}</span>}
      {moments.map((moment) => (
        <div key={moment.id} className="restore-moment">
          <input
            type="checkbox"
            aria-label={title(moment)}
            checked={chosen.has(moment.id)}
            onChange={() => toggle(moment.id)}
          />
          <details className="backup-notice">
            <summary>{title(moment)}</summary>
            <ul>
              {moment.files.map((file) => (
                <li key={file}>{file}</li>
              ))}
              {moment.count > moment.files.length && (
                <li>
                  {fill(t.restoreMore, {
                    count: formatNumber(moment.count - moment.files.length, language),
                  })}
                </li>
              )}
            </ul>
          </details>
        </div>
      ))}
      <DialogError message={error} />
      <div className="backup-actions">
        {earlierFolder && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void versoBridge.invoke("revealInFinder", { path: earlierFolder })}
          >
            {t.restoreEarlier}
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          title={t.restoreSettingsNote}
          disabled={isBusy}
          onClick={onRestoreSettings}
        >
          {t.restoreSettings}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={isBusy}
          onClick={onRestoreEverything}
        >
          {t.restoreEverything}
        </button>
        {moments.length > 0 && (
          <button
            type="button"
            className="btn btn-primary"
            disabled={isBusy || count === 0}
            onClick={() => onRestore(wanted.map((moment) => moment.id))}
          >
            {fill(t.restoreHere, { count: formatNumber(count, language) })}
          </button>
        )}
      </div>
    </section>
  );
}
