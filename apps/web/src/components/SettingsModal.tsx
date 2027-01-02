import { useAction } from "../hooks/useAction";
import { fill } from "../i18n/fill";
import { formatBytes } from "../utils/format";
import { DialogError } from "./DialogError";
import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { TranslationCatalog } from "../i18n/types";
import type {
  IntroductionKind,
  PreferencesDTO,
  UILanguage,
  VersoIndexStatsDTO,
} from "../types/domain";
import { APP_VERSION, type UpdateCheckResult } from "../utils/updateChecker";
import { BackupSettings } from "./BackupSettings";
import { ConfirmDialog } from "./ConfirmDialog";
import { ContactSettings } from "./ContactSettings";
import { AccentColorPicker } from "./AccentColorPicker";
import { DescriberSettings } from "./DescriberSettings";
import { Dialog } from "./Dialog";
import { PhotoAppSettings } from "./PhotoAppSettings";
import { SfIcon } from "./SfIcons";

function formatFaceModelName(activeFaceModel: string | undefined, t: TranslationCatalog): string {
  if (!activeFaceModel || activeFaceModel === "arcface-r100-ane") {
    return t.settingsAIModelArcFace;
  }
  if (activeFaceModel.startsWith("yunet-auraface")) {
    return "AuraFace";
  }
  if (activeFaceModel.startsWith("yunet-arcface")) {
    return t.settingsAIModelOwnArcFace;
  }
  if (activeFaceModel.startsWith("no-face-model")) {
    return t.settingsAIModelNone;
  }
  return activeFaceModel;
}

/** What the person must know about the model of faces, when something is wrong with it. */
function findFaceModelProblem(stats: VersoIndexStatsDTO | null, t: TranslationCatalog) {
  if (stats?.activeFaceModel?.startsWith("no-face-model")) return t.settingsAIModelNoneHint;
  if (stats?.ownFaceModel === "refused") return t.settingsAIOwnModelRefused;
  return null;
}

interface SettingsModalProps {
  t: TranslationCatalog;
  language: UILanguage;
  preferences: PreferencesDTO;
  showMenuBarExtra: boolean;
  launchAtLogin: boolean;
  updateState: UpdateCheckResult | null;
  checkingUpdate: boolean;
  onChangeLanguage: (lang: UILanguage) => void;
  onChangePreferences: (change: Partial<PreferencesDTO>) => void;
  onToggleShowMenuBarExtra: (visible: boolean) => void;
  onToggleLaunchAtLogin: (enabled: boolean) => void;
  onContactsChanged: () => void;
  /** Everything that was refused can be proposed again. */
  onRestoreSuggestions: () => Promise<unknown>;
  onCheckUpdatesNow: () => void;
  onShowIntroduction: (page: IntroductionKind) => void;
  onClose: () => void;
}

export function SettingsModal({
  t,
  language,
  preferences,
  showMenuBarExtra,
  launchAtLogin,
  updateState,
  checkingUpdate,
  onChangeLanguage,
  onChangePreferences,
  onToggleShowMenuBarExtra,
  onToggleLaunchAtLogin,
  onContactsChanged,
  onRestoreSuggestions,
  onCheckUpdatesNow,
  onShowIntroduction,
  onClose,
}: SettingsModalProps) {
  const [aiStats, setAiStats] = useState<VersoIndexStatsDTO | null>(null);
  const faceModelProblem = findFaceModelProblem(aiStats, t);
  const { running, error, run } = useAction<"resetIndex" | "suggestions" | "lock" | "inventory">();
  const [masterFilesLocked, setMasterFilesLocked] = useState(false);
  const [isAskingReset, setIsAskingReset] = useState(false);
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

  const resetAIIndex = () => {
    setIsAskingReset(false);
    void run("resetIndex", async () => setAiStats(await versoBridge.invoke("clearAIIndex")));
  };

  /** The same undo takes it back. */
  const restoreSuggestions = () =>
    run("suggestions", async () => {
      await onRestoreSuggestions();
      setAiStats(await versoBridge.invoke("getAIIndexStats"));
    });

  const toggleMasterLock = () =>
    run("lock", async () => {
      const locked = !masterFilesLocked;
      const result = await versoBridge.invoke("setMasterFilesLocked", { locked });
      setMasterFilesLocked(result.masterFilesLocked);
    });

  const exportInventory = () =>
    run("inventory", async () => {
      setInventoryExportMessage(null);
      const result = await versoBridge.invoke("exportArchivalInventory", {});
      if (result.cancelled) return;
      setInventoryExportMessage(
        fill(t.settingsInventoryExportSuccess, { count: result.photoCount }),
      );
    });

  const shortcuts = [
    { keys: "Ctrl+F", label: t.shortcutSearch },
    { keys: "Ctrl+,", label: t.shortcutSettings },
    {
      keys: "Ctrl+1 / Ctrl+2 / Ctrl+3",
      label: t.shortcutTabs,
    },
    { keys: "Ctrl+A", label: t.shortcutSelectAll },
    { keys: "Space", label: t.shortcutQuickLook },
    { keys: "Ctrl+Z", label: t.shortcutUndo },
    { keys: "Ctrl+Y", label: t.shortcutRedo },
    { keys: "F2", label: t.shortcutRename },
    { keys: "0 – 5", label: t.shortcutRating },
    { keys: ".", label: t.shortcutFavorite },
    { keys: "Delete", label: t.trashPhotosAction },
    { keys: "Ctrl+↵", label: t.nextPhotoAction },
    { keys: "Ctrl+R", label: t.shortcutScan },
    { keys: "Ctrl+Shift+N", label: t.shortcutNewFolder },
  ];

  return (
    <Dialog title={t.settingsTitle} className="modal-sheet settings-modal" onClose={onClose}>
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
                    className={`glass-tab-btn ${preferences.appearance === opt.id ? "is-active" : ""}`}
                    onClick={() => onChangePreferences({ appearance: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <AccentColorPicker
              t={t}
              color={preferences.accentColor}
              onChange={(accentColor) => onChangePreferences({ accentColor })}
            />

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
                    className={`glass-tab-btn ${preferences.textScale === opt.id ? "is-active" : ""}`}
                    onClick={() => onChangePreferences({ textScale: opt.id })}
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
                aria-checked={preferences.highContrast}
                data-testid="high-contrast-switch"
                className="mac-switch"
                onClick={() => onChangePreferences({ highContrast: !preferences.highContrast })}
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
                {faceModelProblem && (
                  <span className="meta-muted" role="status" data-testid="ai-engine-problem">
                    {faceModelProblem}
                  </span>
                )}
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
                  <span className="settings-ai-metric-label">{t.settingsAIIndexedPhotosLabel}</span>
                </div>
                <div className="settings-ai-metric">
                  <span className="settings-ai-metric-value" data-testid="ai-indexed-faces">
                    {aiStats?.indexedFaceCount ?? 0}
                  </span>
                  <span className="settings-ai-metric-label">{t.settingsAIIndexedFacesLabel}</span>
                </div>
                <div className="settings-ai-metric">
                  <span className="settings-ai-metric-value" data-testid="ai-dismissed-count">
                    {aiStats?.dismissedSuggestionCount ?? 0}
                  </span>
                  <span className="settings-ai-metric-label">{t.settingsAIDismissedLabel}</span>
                </div>
                <div className="settings-ai-metric">
                  <span className="settings-ai-metric-value" data-testid="ai-db-size">
                    {formatBytes(aiStats?.databaseSizeBytes ?? 0, language)}
                  </span>
                  <span className="settings-ai-metric-label">{t.settingsAIIndexSizeLabel}</span>
                </div>
              </div>
            </div>

            <div className="settings-row settings-ai-actions-row">
              {(aiStats?.dismissedSuggestionCount ?? 0) > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={running !== null}
                  onClick={() => void restoreSuggestions()}
                >
                  {t.restoreSuggestionsAction}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                disabled={running === "resetIndex"}
                onClick={() => setIsAskingReset(true)}
                data-testid="ai-reset-index-btn"
              >
                <SfIcon name="arrow.clockwise" size={13} />
                <span>
                  {running === "resetIndex" ? t.settingsAIResetting : t.settingsAIResetButton}
                </span>
              </button>
            </div>
            <DescriberSettings t={t} language={language} />
            <ContactSettings t={t} language={language} onChanged={onContactsChanged} />
          </div>
        </section>

        <PhotoAppSettings t={t} />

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
                disabled={running === "lock"}
                data-testid="master-lock-switch"
                className="mac-switch"
                onClick={() => void toggleMasterLock()}
              >
                <span className="mac-switch-thumb" />
              </button>
            </div>

            <BackupSettings t={t} language={language} />

            <div className="settings-row">
              <div className="settings-version-block">
                <span className="settings-row-label">{t.settingsInventoryExportLabel}</span>
                <span className="meta-muted">{t.settingsInventoryExportNote}</span>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={running === "inventory"}
                data-testid="export-inventory-btn"
                onClick={() => void exportInventory()}
              >
                <SfIcon name="square.and.arrow.up" size={14} />
                <span>
                  {running === "inventory"
                    ? t.settingsInventoryExporting
                    : t.settingsInventoryExportButton}
                </span>
              </button>
            </div>

            <DialogError message={error} />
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

            <div className="settings-row settings-introductions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onShowIntroduction("news")}
              >
                {t.introductionNews}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onShowIntroduction("welcome")}
              >
                {t.introductionWelcome}
              </button>
            </div>

            <div className="settings-row">
              <span className="settings-row-label">{t.settingsAutoCheckLabel}</span>
              <button
                type="button"
                role="switch"
                aria-checked={preferences.checksForUpdates}
                className="mac-switch"
                onClick={() =>
                  onChangePreferences({ checksForUpdates: !preferences.checksForUpdates })
                }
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
      {isAskingReset && (
        <ConfirmDialog
          title={t.resetAnalysisQuestion}
          body={t.resetAnalysisNote}
          cancelLabel={t.cancelAction}
          confirmLabel={t.resetAnalysisConfirm}
          onCancel={() => setIsAskingReset(false)}
          onConfirm={resetAIIndex}
        />
      )}
    </Dialog>
  );
}
