import type { StatusNotice } from "../hooks/useAppSnapshot";
import type { TranslationCatalog } from "../i18n";
import type { UpdateCheckResult } from "../utils/updateChecker";

interface AppNoticesProps {
  t: TranslationCatalog;
  error: string | null;
  notice: StatusNotice | null;
  /** The new version to offer, if any. */
  update: UpdateCheckResult | null;
  canUndo: boolean;
  onDismissError: () => void;
  onDismissNotice: () => void;
  onDismissUpdate: () => void;
  onUndo: () => void;
}

/** The messages above the window. An error hides the others. */
export function AppNotices({
  t,
  error,
  notice,
  update,
  canUndo,
  onDismissError,
  onDismissNotice,
  onDismissUpdate,
  onUndo,
}: AppNoticesProps) {
  if (error) {
    return (
      <div className="error-toast" role="alert">
        <span>{error}</span>
        <button
          type="button"
          className="btn btn-ghost"
          aria-label={t.closeAction}
          onClick={onDismissError}
        >
          ✕
        </button>
      </div>
    );
  }
  return (
    <>
      {notice && (
        <div
          className="error-toast"
          style={{ borderColor: "var(--color-hairline-strong)" }}
          role="status"
        >
          <span>{notice.message}</span>
          {notice.canUndo && canUndo && (
            <button type="button" className="btn" onClick={onUndo}>
              {t.undoRenameAction}
            </button>
          )}
          {notice.action && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                notice.action?.run();
                onDismissNotice();
              }}
            >
              {notice.action.label}
            </button>
          )}
          <button
            type="button"
            className="btn btn-quiet"
            aria-label={t.closeAction}
            onClick={onDismissNotice}
          >
            ✕
          </button>
        </div>
      )}
      {update && (
        <div className="error-toast update-toast" role="status">
          <span>{t.updateAvailableBanner.replace("{version}", update.latestVersion ?? "")}</span>
          <a href={update.releaseUrl} target="_blank" rel="noreferrer" className="btn btn-primary">
            {t.updateDownloadAction}
          </a>
          <button type="button" className="btn btn-quiet" onClick={onDismissUpdate}>
            {t.updateSkipAction}
          </button>
        </div>
      )}
    </>
  );
}
