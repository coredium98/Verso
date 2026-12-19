import { useEffect } from "react";
import { createPortal } from "react-dom";
import type { TranslationCatalog } from "../i18n/types";
import type { UILanguage } from "../types/domain";
import { detectDesktopPlatform, formatPrimaryShortcut } from "../utils/platform";
import { APP_VERSION, type UpdateCheckResult } from "../utils/updateChecker";
import { SfIcon } from "./SfIcons";

export type AppearanceMode = "system" | "light" | "dark";

interface SettingsModalProps {
  t: TranslationCatalog;
  language: UILanguage;
  appearance: AppearanceMode;
  autoCheckUpdates: boolean;
  showMenuBarExtra: boolean;
  launchAtLogin: boolean;
  updateState: UpdateCheckResult | null;
  checkingUpdate: boolean;
  onChangeLanguage: (lang: UILanguage) => void;
  onChangeAppearance: (mode: AppearanceMode) => void;
  onToggleAutoCheckUpdates: (enabled: boolean) => void;
  onToggleShowMenuBarExtra: (visible: boolean) => void;
  onToggleLaunchAtLogin: (enabled: boolean) => void;
  onCheckUpdatesNow: () => void;
  onClose: () => void;
}

export function SettingsModal({
  t,
  language,
  appearance,
  autoCheckUpdates,
  showMenuBarExtra,
  launchAtLogin,
  updateState,
  checkingUpdate,
  onChangeLanguage,
  onChangeAppearance,
  onToggleAutoCheckUpdates,
  onToggleShowMenuBarExtra,
  onToggleLaunchAtLogin,
  onCheckUpdatesNow,
  onClose,
}: SettingsModalProps) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const platform = detectDesktopPlatform();
  const shortcuts = [
    { keys: formatPrimaryShortcut("F", { platform }), label: t.shortcutSearch },
    { keys: formatPrimaryShortcut(",", { platform }), label: t.shortcutSettings },
    {
      keys: `${formatPrimaryShortcut("1", { platform })} / ${formatPrimaryShortcut("2", { platform })} / ${formatPrimaryShortcut("3", { platform })}`,
      label: t.shortcutTabs,
    },
    { keys: formatPrimaryShortcut("A", { platform }), label: t.shortcutSelectAll },
    { keys: "Space", label: t.shortcutQuickLook },
    { keys: formatPrimaryShortcut("Z", { platform }), label: t.shortcutUndo },
    { keys: formatPrimaryShortcut("R", { platform }), label: t.shortcutScan },
    { keys: formatPrimaryShortcut("N", { shift: true, platform }), label: t.shortcutNewFolder },
  ];

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.settingsTitle}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-sheet settings-modal">
        <div className="settings-modal-header">
          <div className="settings-modal-title-row">
            <SfIcon name="gearshape" size={18} />
            <h2>{t.settingsTitle}</h2>
          </div>
          <button
            type="button"
            className="glass-icon-btn"
            aria-label={t.closeAction}
            onClick={onClose}
          >
            <SfIcon name="xmark" size={14} />
          </button>
        </div>

        <div className="settings-modal-body">
          {/* Appearance & General */}
          <section className="settings-group">
            <h3 className="settings-group-title">{t.settingsGeneralSection}</h3>
            <div className="grouped-tray settings-card">
              <div className="settings-row">
                <span className="settings-row-label">{t.settingsAppearanceLabel}</span>
                <div className="glass-capsule">
                  {(
                    [
                      { id: "system", label: t.appearanceSystem },
                      { id: "light", label: t.appearanceLight },
                      { id: "dark", label: t.appearanceDark },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`glass-tab-btn ${appearance === opt.id ? "is-active" : ""}`}
                      onClick={() => onChangeAppearance(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="settings-row">
                <span className="settings-row-label">{t.languageLabel}</span>
                <div className="glass-capsule">
                  <button
                    type="button"
                    className={`glass-tab-btn ${language === "fr" ? "is-active" : ""}`}
                    onClick={() => onChangeLanguage("fr")}
                  >
                    Français
                  </button>
                  <button
                    type="button"
                    className={`glass-tab-btn ${language === "en" ? "is-active" : ""}`}
                    onClick={() => onChangeLanguage("en")}
                  >
                    English
                  </button>
                </div>
              </div>

              {platform === "macos" && (
                <div className="settings-row">
                  <span className="settings-row-label">{t.menuBarIconLabel}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showMenuBarExtra}
                    className="mac-switch"
                    onClick={() => onToggleShowMenuBarExtra(!showMenuBarExtra)}
                  >
                    <span className="mac-switch-thumb" />
                  </button>
                </div>
              )}

              <div className="settings-row">
                <span className="settings-row-label">{t.launchAtLoginLabel}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={launchAtLogin}
                  className="mac-switch"
                  onClick={() => onToggleLaunchAtLogin(!launchAtLogin)}
                >
                  <span className="mac-switch-thumb" />
                </button>
              </div>
            </div>
          </section>

          {/* About & Software Updates */}
          <section className="settings-group">
            <h3 className="settings-group-title">{t.settingsUpdatesSection}</h3>
            <div className="grouped-tray settings-card">
              <div className="settings-row">
                <div className="settings-version-block">
                  <strong>Verso v{APP_VERSION}</strong>
                  <span className="meta-muted">{t.settingsLocalPrivacyNote}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={checkingUpdate}
                  onClick={onCheckUpdatesNow}
                >
                  <SfIcon name="arrow.down.circle" size={14} />
                  <span>
                    {checkingUpdate ? t.settingsCheckingUpdates : t.settingsCheckUpdatesButton}
                  </span>
                </button>
              </div>

              {updateState && (
                <div
                  className={`settings-update-status ${
                    updateState.status === "update_available" ? "is-available" : ""
                  }`}
                >
                  {updateState.status === "update_available" ? (
                    <>
                      <span>
                        {t.updateAvailableBanner.replace(
                          "{version}",
                          updateState.latestVersion ?? "",
                        )}
                      </span>
                      <a
                        href={updateState.releaseUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-primary"
                      >
                        {t.updateDownloadAction}
                      </a>
                    </>
                  ) : updateState.status === "up_to_date" ? (
                    <span>{t.settingsUpToDateLabel}</span>
                  ) : (
                    <span>{t.settingsUpdateErrorLabel}</span>
                  )}
                </div>
              )}

              <div className="settings-row">
                <span className="settings-row-label">{t.settingsAutoCheckLabel}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoCheckUpdates}
                  className="mac-switch"
                  onClick={() => onToggleAutoCheckUpdates(!autoCheckUpdates)}
                >
                  <span className="mac-switch-thumb" />
                </button>
              </div>
            </div>
          </section>

          {/* Keyboard Shortcuts */}
          <section className="settings-group">
            <h3 className="settings-group-title">{t.settingsShortcutsSection}</h3>
            <div className="grouped-tray settings-card settings-shortcuts-grid">
              {shortcuts.map((sc) => (
                <div key={sc.keys} className="settings-shortcut-row">
                  <span className="settings-row-label">{sc.label}</span>
                  <kbd className="smart-search-kbd">{sc.keys}</kbd>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}
