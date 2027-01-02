import { useEffect } from "react";
import { useAction } from "../hooks/useAction";
import type { TranslationCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import {
  choosePhotoEditor,
  readPhotoApps,
  showPhotoApp,
  usePhotoApps,
} from "../utils/photoAppStore";
import { DialogError } from "./DialogError";

/** Which app edits the photos, and which ones are in the menus. */
export function PhotoAppSettings({ t }: { t: TranslationCatalog }) {
  const { apps, editorID } = usePhotoApps();
  const { running, error, run } = useAction<"change">();

  useEffect(() => {
    // The list of the last time stays.
    void readPhotoApps().catch(() => undefined);
  }, []);

  if (apps.length === 0) return null;
  const shownCount = apps.filter((app) => app.isShown).length;

  return (
    <section className="settings-group">
      <h3 className="settings-group-title">{t.photoAppsSection}</h3>
      <div className="grouped-tray settings-card">
        <label className="settings-row">
          <span className="settings-version-block">
            <span className="settings-row-label">{t.photoEditorLabel}</span>
            <span className="meta-muted">{t.photoEditorNote}</span>
          </span>
          <select
            className="select-field"
            value={editorID ?? ""}
            disabled={running !== null}
            onChange={(event) => {
              const appID = event.target.value || null;
              void run("change", () => choosePhotoEditor(appID));
            }}
          >
            {apps.map((app) => (
              <option key={app.id} value={app.id}>
                {app.name}
              </option>
            ))}
            <option value="">{t.noPhotoEditor}</option>
          </select>
        </label>
        <details className="settings-row">
          <summary>{fill(t.photoAppsInMenu, { shown: shownCount, count: apps.length })}</summary>
          <ul className="photo-app-list">
            {apps.map((app) => (
              <li key={app.id}>
                {app.icon && <img src={app.icon} alt="" width={18} height={18} />}
                <span>{app.name}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={app.isShown}
                  aria-label={app.name}
                  disabled={running !== null}
                  className="mac-switch"
                  onClick={() => void run("change", () => showPhotoApp(app.id, !app.isShown))}
                >
                  <span className="mac-switch-thumb" />
                </button>
              </li>
            ))}
          </ul>
        </details>
        <DialogError message={error} />
      </div>
    </section>
  );
}
