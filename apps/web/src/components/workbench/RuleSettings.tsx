import type { ReactNode } from "react";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { FolderRuleDTO, MediaFilterMode, UpdateRulePayload } from "../../types/domain";
import { Segmented } from "../Segmented";
import { DirectPrefixField } from "./DirectPrefixField";

type RuleChange = Omit<UpdateRulePayload, "ruleID">;

/** The parts that are open. */
export interface OpenSettings {
  main: boolean;
  advanced: boolean;
}

interface RuleSettingsProps {
  rule: FolderRuleDTO;
  t: TranslationCatalog;
  open: OpenSettings;
  onOpenChange: (open: OpenSettings) => void;
  onUpdateRule: (payload: UpdateRulePayload) => void;
  /** The next photos with this word in their name wait for the person again. */
  onForgetFolder: (word: string) => void;
}

interface SettingRowProps {
  title: string;
  hint?: string;
  /** The field that the title names, when there is only one. */
  fieldID?: string;
  children: ReactNode;
}

function SettingRow({ title, hint, fieldID, children }: SettingRowProps) {
  const copy = (
    <>
      <span className="form-row-title">{title}</span>
      {hint && <span className="form-row-hint">{hint}</span>}
    </>
  );
  return (
    <div className="form-row">
      {fieldID ? (
        <label className="form-row-label" htmlFor={fieldID}>
          {copy}
        </label>
      ) : (
        <div className="form-row-label">{copy}</div>
      )}
      <div className="form-row-control">{children}</div>
    </div>
  );
}

interface CheckboxProps {
  label: string;
  isChecked: boolean;
  onChange: (isChecked: boolean) => void;
}

function Checkbox({ label, isChecked, onChange }: CheckboxProps) {
  return (
    <label className="checkbox-label">
      <input
        type="checkbox"
        checked={isChecked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

interface SettingsPartProps {
  rule: FolderRuleDTO;
  t: TranslationCatalog;
  onChange: (change: RuleChange) => void;
}

function AdvancedSettings({ rule, t, onChange }: SettingsPartProps) {
  return (
    <>
      <SettingRow title={`${t.separatorLabel} & ${t.zeroPadLabel}`}>
        <select
          aria-label={t.separatorLabel}
          className="select-field"
          value={rule.separator}
          onChange={(event) => onChange({ separator: event.target.value })}
        >
          <option value="-">{t.separatorHyphen}</option>
          <option value="_">{t.separatorUnderscore}</option>
          <option value=".">{t.separatorDot}</option>
          <option value=" ">{t.separatorSpace}</option>
        </select>
        <select
          aria-label={t.zeroPadLabel}
          className="select-field"
          value={rule.zeroPadDigits}
          onChange={(event) => onChange({ zeroPadDigits: Number(event.target.value) })}
        >
          <option value={1}>1, 2, 3</option>
          <option value={2}>01, 02, 03</option>
          <option value={3}>001, 002, 003</option>
          <option value={4}>0001, 0002</option>
        </select>
      </SettingRow>

      <SettingRow title={t.mediaFilterLabel} fieldID="media-select">
        <select
          id="media-select"
          className="select-field"
          value={rule.mediaFilter}
          onChange={(event) => onChange({ mediaFilter: event.target.value as MediaFilterMode })}
        >
          <option value="photosAndVideos">{t.mediaFilterPhotosAndVideos}</option>
          <option value="photosOnly">{t.mediaFilterPhotosOnly}</option>
          <option value="videosOnly">{t.mediaFilterVideosOnly}</option>
          <option value="allFiles">{t.mediaFilterAllFiles}</option>
        </select>
      </SettingRow>

      <div className="form-row">
        <span className="form-row-title">{t.optionsLabel}</span>
        <div className="form-row-control" style={{ gap: "16px", flexWrap: "wrap" }}>
          {rule.targetMode === "subfolders" && (
            <>
              <Checkbox
                label={t.includeNestedLabel}
                isChecked={rule.includeNestedSubfolders}
                onChange={(includeNestedSubfolders) => onChange({ includeNestedSubfolders })}
              />
              <Checkbox
                label={t.autoNormalizeSubfoldersLabel}
                isChecked={rule.autoNormalizeSubfolders ?? true}
                onChange={(autoNormalizeSubfolders) => onChange({ autoNormalizeSubfolders })}
              />
            </>
          )}
          <Checkbox
            label={t.lowercaseExtLabel}
            isChecked={rule.lowercaseExtension}
            onChange={(lowercaseExtension) => onChange({ lowercaseExtension })}
          />
        </div>
      </div>
    </>
  );
}

interface MainSettingsProps extends SettingsPartProps {
  showAdvanced: boolean;
  onToggleAdvanced: () => void;
}

function MainSettings({ rule, t, onChange, showAdvanced, onToggleAdvanced }: MainSettingsProps) {
  return (
    <div className="grouped-tray" style={{ marginTop: "8px" }}>
      <SettingRow
        title={t.targetModeLabel}
        hint={
          rule.targetMode === "subfolders" ? t.targetModeSubfoldersHint : t.targetModeDirectHint
        }
      >
        <Segmented
          label={t.targetModeLabel}
          value={rule.targetMode}
          options={[
            { value: "subfolders", label: t.targetModeSubfolders },
            { value: "directFolder", label: t.targetModeDirect },
          ]}
          onChange={(targetMode) => onChange({ targetMode })}
        />
      </SettingRow>

      {rule.targetMode === "directFolder" && (
        <SettingRow title={t.directPrefixLabel} fieldID="direct-prefix-input">
          <DirectPrefixField
            rule={rule}
            t={t}
            onChange={(customPrefix) => onChange({ customPrefix })}
          />
        </SettingRow>
      )}

      <SettingRow
        title={t.counterScopeLabel}
        hint={
          rule.counterScope === "perPrefix"
            ? t.counterScopePerPrefixHint
            : t.counterScopePerFolderHint
        }
      >
        <Segmented
          label={t.counterScopeLabel}
          value={rule.counterScope}
          options={[
            { value: "perPrefix", label: t.counterScopePerPrefix },
            { value: "perFolder", label: t.counterScopePerFolder },
          ]}
          onChange={(counterScope) => onChange({ counterScope })}
        />
      </SettingRow>

      <button
        type="button"
        className="disclosure-row"
        aria-expanded={showAdvanced}
        onClick={onToggleAdvanced}
      >
        <span className="disclosure-chevron">{showAdvanced ? "▾" : "▸"}</span>
        <span>{t.advancedSettingsLabel}</span>
      </button>
      {showAdvanced && <AdvancedSettings rule={rule} t={t} onChange={onChange} />}
    </div>
  );
}

interface RememberedFoldersProps {
  folders: Record<string, string>;
  t: TranslationCatalog;
  onForget: (word: string) => void;
}

/** Where new photos go without a question, since the person once said "always". */
function RememberedFolders({ folders, t, onForget }: RememberedFoldersProps) {
  return (
    <div className="grouped-tray" style={{ marginTop: "8px" }} data-testid="remembered-folders">
      <div className="form-row">
        <div className="form-row-label">
          <span className="form-row-title">{t.rememberedFoldersLabel}</span>
          <span className="form-row-hint">{t.rememberedFoldersHint}</span>
        </div>
      </div>
      {Object.entries(folders).map(([word, folder]) => (
        <SettingRow
          key={word}
          title={fill(t.photosNamedLabel, { word })}
          hint={folder || t.staysAtTopLabel}
        >
          <button
            type="button"
            className="btn btn-quiet studio-compact-btn"
            aria-label={`${t.forgetFolderAction} : ${word}`}
            onClick={() => onForget(word)}
          >
            {t.forgetFolderAction}
          </button>
        </SettingRow>
      ))}
    </div>
  );
}

/** How a folder numbers its files: a summary that opens on the settings. */
export function RuleSettings({
  rule,
  t,
  open,
  onOpenChange,
  onUpdateRule,
  onForgetFolder,
}: RuleSettingsProps) {
  return (
    <section className="section-block">
      <div className="grouped-tray org-summary-bar">
        <div className="org-summary-copy">
          <strong>
            {rule.targetMode === "subfolders" ? t.targetModeSubfolders : t.targetModeDirect}
          </strong>
          <span className="meta-muted">
            <span className="meta-separator"> · </span>
            {rule.counterScope === "perPrefix" ? t.counterScopePerPrefix : t.counterScopePerFolder}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          aria-expanded={open.main}
          onClick={() => onOpenChange({ ...open, main: !open.main })}
        >
          {open.main ? "▾ " : "▸ "}
          {t.sectionModeAndBatch}
        </button>
      </div>
      {open.main && (
        <MainSettings
          rule={rule}
          t={t}
          showAdvanced={open.advanced}
          onToggleAdvanced={() => onOpenChange({ ...open, advanced: !open.advanced })}
          onChange={(change) => onUpdateRule({ ruleID: rule.id, ...change })}
        />
      )}
      {open.main && Object.keys(rule.rememberedFolders).length > 0 && (
        <RememberedFolders folders={rule.rememberedFolders} t={t} onForget={onForgetFolder} />
      )}
    </section>
  );
}
