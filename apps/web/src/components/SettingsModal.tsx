import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { versoBridge } from "../bridge/client";
import type { TranslationCatalog } from "../i18n/types";
import type { UILanguage, VersoIndexStatsDTO } from "../types/domain";
import { detectDesktopPlatform, formatPrimaryShortcut } from "../utils/platform";
import { APP_VERSION, type UpdateCheckResult } from "../utils/updateChecker";
import { SfIcon } from "./SfIcons";

export type AppearanceMode = "system" | "light" | "dark";
export type TextScaleMode = "normal" | "large";

function formatIndexBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 KB";
  }
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatFaceModelName(activeFaceModel: string | undefined, t: TranslationCatalog): string {
  if (!activeFaceModel || activeFaceModel === "arcface-r100-ane") {
    return t.settingsAIModelArcFace;
  }
  if (activeFaceModel.startsWith("vision")) {
    return t.settingsAIModelVisionFallback;
  }
  if (activeFaceModel.startsWith("sface")) {
    return t.settingsAIModelSFace;
  }
  if (activeFaceModel.startsWith("verso-local-vision")) {
    return "Verso Local Vision (128-D)";
  }
  return activeFaceModel;
}

interface SettingsModalProps {
  t: TranslationCatalog;
  language: UILanguage;
  appearance: AppearanceMode;
  textScale?: TextScaleMode;
  highContrast?: boolean;
  autoCheckUpdates: boolean;
  showMenuBarExtra: boolean;
  launchAtLogin: boolean;
  updateState: UpdateCheckResult | null;
  checkingUpdate: boolean;
  onChangeLanguage: (lang: UILanguage) => void;
  onChangeAppearance: (mode: AppearanceMode) => void;
  onChangeTextScale?: (mode: TextScaleMode) => void;
  onToggleHighContrast?: (enabled: boolean) => void;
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
  textScale = "normal",
  highContrast = false,
  autoCheckUpdates,
  showMenuBarExtra,
  launchAtLogin,
  updateState,
  checkingUpdate,
  onChangeLanguage,
  onChangeAppearance,
  onChangeTextScale,
  onToggleHighContrast,
  onToggleAutoCheckUpdates,
  onToggleShowMenuBarExtra,
  onToggleLaunchAtLogin,
  onCheckUpdatesNow,
  onClose,
}: SettingsModalProps) {
  const [aiStats, setAiStats] = useState<VersoIndexStatsDTO | null>(null);
  const [resettingAI, setResettingAI] = useState(false);
  const [masterFilesLocked, setMasterFilesLocked] = useState(false);
  const [togglingLock, setTogglingLock] = useState(false);
  const [exportingInventory, setExportingInventory] = useState(false);
  const [inventoryExportMessage, setInventoryExportMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      versoBridge.invoke("getAIIndexStats").catch(() => null),
      versoBridge.invoke("getMasterFilesLocked").catch(() => null),
    ]).then(([stats, lockState]) => {
      if (cancelled) return;
      if (stats) {
        setAiStats(stats);
      }
      if (lockState) {
        setMasterFilesLocked(Boolean(lockState.masterFilesLocked));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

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

  const handleResetAIIndex = async () => {
    setResettingAI(true);
    try {
      const cleared = await versoBridge.invoke("clearAIIndex");
      setAiStats(cleared);
    } catch {
      // Non-fatal: retain last displayed stats if native reset fails
    } finally {
      setResettingAI(false);
    }
  };

  const handleToggleMasterLock = async () => {
    const nextLocked = !masterFilesLocked;
    setTogglingLock(true);
    try {
      const res = await versoBridge.invoke("setMasterFilesLocked", { locked: nextLocked });
      setMasterFilesLocked(Boolean(res.masterFilesLocked));
    } catch {
      // Non-fatal: retain current lock state
    } finally {
      setTogglingLock(false);
    }
  };

  const handleExportInventory = async () => {
    setExportingInventory(true);
    setInventoryExportMessage(null);
    try {
      const res = await versoBridge.invoke("exportArchivalInventory", {});
      if (!res.cancelled) {
        setInventoryExportMessage(
          t.settingsInventoryExportSuccess.replace("{count}", String(res.photoCount)),
        );
      }
    } catch {
      // Non-fatal: native error banner surfaces any write error
    } finally {
      setExportingInventory(false);
    }
  };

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
    { keys: formatPrimaryShortcut("↵", { platform }), label: t.shortcutApplyNext },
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
                <span className="settings-row-label">{t.settingsTextScaleLabel}</span>
                <div className="glass-capsule">
                  {(
                    [
                      { id: "normal", label: t.textScaleNormal },
                      { id: "large", label: t.textScaleLarge },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`text-scale-${opt.id}`}
                      className={`glass-tab-btn ${textScale === opt.id ? "is-active" : ""}`}
                      onClick={() => onChangeTextScale?.(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="settings-row">
                <span className="settings-row-label">{t.settingsHighContrastLabel}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={highContrast}
                  data-testid="high-contrast-switch"
                  className="mac-switch"
                  onClick={() => onToggleHighContrast?.(!highContrast)}
                >
                  <span className="mac-switch-thumb" />
                </button>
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

          {/* On-Device AI Engine */}
          <section className="settings-group">
            <h3 className="settings-group-title">{t.settingsAISection}</h3>
            <div className="grouped-tray settings-card">
              <div className="settings-row">
                <div className="settings-version-block">
                  <span className="settings-row-label">{t.settingsAIEngineLabel}</span>
                  <span className="meta-muted">{t.settingsAIPrivacyNote}</span>
                </div>
                <div className="settings-ai-badges">
                  <span className="settings-ai-engine-badge" data-testid="ai-engine-name">
                    <SfIcon name="sparkles" size={12} />
                    <span>{formatFaceModelName(aiStats?.activeFaceModel, t)}</span>
                  </span>
                  <span className="people-clusters-local-pill">{t.peopleClustersLocalBadge}</span>
                </div>
              </div>

              <div className="settings-row">
                <div className="settings-ai-metrics-grid">
                  <div className="settings-ai-metric">
                    <span className="settings-ai-metric-value" data-testid="ai-indexed-photos">
                      {aiStats?.indexedPhotoCount ?? 0}
                    </span>
                    <span className="settings-ai-metric-label">
                      {t.settingsAIIndexedPhotosLabel}
                    </span>
                  </div>
                  <div className="settings-ai-metric">
                    <span className="settings-ai-metric-value" data-testid="ai-indexed-faces">
                      {aiStats?.indexedFaceCount ?? 0}
                    </span>
                    <span className="settings-ai-metric-label">
                      {t.settingsAIIndexedFacesLabel}
                    </span>
                  </div>
                  <div className="settings-ai-metric">
                    <span className="settings-ai-metric-value" data-testid="ai-dismissed-count">
                      {aiStats?.dismissedSuggestionCount ?? 0}
                    </span>
                    <span className="settings-ai-metric-label">{t.settingsAIDismissedLabel}</span>
                  </div>
                  <div className="settings-ai-metric">
                    <span className="settings-ai-metric-value" data-testid="ai-db-size">
                      {formatIndexBytes(aiStats?.databaseSizeBytes ?? 0)}
                    </span>
                    <span className="settings-ai-metric-label">{t.settingsAIIndexSizeLabel}</span>
                  </div>
                </div>
              </div>

              <div className="settings-row settings-ai-actions-row">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={resettingAI}
                  onClick={() => void handleResetAIIndex()}
                  data-testid="ai-reset-index-btn"
                >
                  <SfIcon name="arrow.clockwise" size={13} />
                  <span>{resettingAI ? t.settingsAIResetting : t.settingsAIResetButton}</span>
                </button>
              </div>
            </div>
          </section>

          {/* Protection & Archival Backup */}
          <section className="settings-group">
            <h3 className="settings-group-title">{t.settingsProtectionSection}</h3>
            <div className="grouped-tray settings-card">
              <div className="settings-row">
                <div className="settings-version-block">
                  <span className="settings-row-label">{t.settingsMasterLockLabel}</span>
                  <span className="meta-muted">{t.settingsMasterLockNote}</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={masterFilesLocked}
                  disabled={togglingLock}
                  data-testid="master-lock-switch"
                  className="mac-switch"
                  onClick={() => void handleToggleMasterLock()}
                >
                  <span className="mac-switch-thumb" />
                </button>
              </div>

              <div className="settings-row">
                <div className="settings-version-block">
                  <span className="settings-row-label">{t.settingsInventoryExportLabel}</span>
                  <span className="meta-muted">{t.settingsInventoryExportNote}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={exportingInventory}
                  data-testid="export-inventory-btn"
                  onClick={() => void handleExportInventory()}
                >
                  <SfIcon name="square.and.arrow.up" size={14} />
                  <span>
                    {exportingInventory
                      ? t.settingsInventoryExporting
                      : t.settingsInventoryExportButton}
                  </span>
                </button>
              </div>

              {inventoryExportMessage && (
                <div className="settings-update-status" data-testid="export-inventory-status">
                  <span>{inventoryExportMessage}</span>
                </div>
              )}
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
