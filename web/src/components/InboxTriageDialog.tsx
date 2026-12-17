import { useEffect, useState } from "react";
import type { TranslationCatalog } from "../i18n";
import type { InboxRoutingDecisionDTO, RootInboxPreviewDTO, UILanguage } from "../types/domain";

interface InboxTriageDialogProps {
  preview: RootInboxPreviewDTO;
  language: UILanguage;
  t: TranslationCatalog;
  onAddIgnoredPrefix: (prefix: string) => Promise<void>;
  onRemoveIgnoredPrefix: (prefix: string) => Promise<void>;
  onCancel: () => void;
  onConfirm: (decisions: InboxRoutingDecisionDTO[]) => void;
}

interface GroupDraft {
  mode: "moveToExisting" | "createAndMove" | "skip";
  existingTarget: string;
  newFolderName: string;
  rememberRoute: boolean;
}

export function InboxTriageDialog({
  preview,
  language,
  t,
  onAddIgnoredPrefix,
  onRemoveIgnoredPrefix,
  onCancel,
  onConfirm,
}: InboxTriageDialogProps) {
  const [customPrefixInput, setCustomPrefixInput] = useState("");
  const [drafts, setDrafts] = useState<Record<string, GroupDraft>>(() => {
    const initial: Record<string, GroupDraft> = {};
    for (const g of preview.groups) {
      const hasMatch = Boolean(g.suggestedExistingSubfolder);
      initial[g.normalizedKeyword] = {
        mode: hasMatch ? "moveToExisting" : "createAndMove",
        existingTarget: g.suggestedExistingSubfolder ?? preview.availableSubfolders[0] ?? "",
        newFolderName: g.suggestedNewFolderName,
        rememberRoute: true,
      };
    }
    return initial;
  });

  // Re-initialize group suggestions whenever the user strips/removes a prefix and groups recompute.
  useEffect(() => {
    const next: Record<string, GroupDraft> = {};
    for (const g of preview.groups) {
      const hasMatch = Boolean(g.suggestedExistingSubfolder);
      next[g.normalizedKeyword] = {
        mode: hasMatch ? "moveToExisting" : "createAndMove",
        existingTarget: g.suggestedExistingSubfolder ?? preview.availableSubfolders[0] ?? "",
        newFolderName: g.suggestedNewFolderName,
        rememberRoute: true,
      };
    }
    setDrafts(next);
  }, [preview.availableSubfolders, preview.groups]);

  const updateDraft = (key: string, patch: Partial<GroupDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [key]: { ...prev[key], ...patch },
    }));
  };

  const activeFileCount = preview.groups.reduce((sum, g) => {
    const d = drafts[g.normalizedKeyword];
    if (!d || d.mode === "skip") return sum;
    const target = d.mode === "moveToExisting" ? d.existingTarget.trim() : d.newFolderName.trim();
    return target ? sum + g.filenames.length : sum;
  }, 0);

  const handleApply = () => {
    const decisions: InboxRoutingDecisionDTO[] = preview.groups.map((g) => {
      const d = drafts[g.normalizedKeyword];
      if (!d || d.mode === "skip") {
        return {
          normalizedKeyword: g.normalizedKeyword,
          filenames: g.filenames,
          mode: "skip",
          targetSubfolder: "",
          rememberRoute: false,
        };
      }
      return {
        normalizedKeyword: g.normalizedKeyword,
        filenames: g.filenames,
        mode: d.mode,
        targetSubfolder:
          d.mode === "moveToExisting" ? d.existingTarget.trim() : d.newFolderName.trim(),
        rememberRoute: d.rememberRoute,
      };
    });
    onConfirm(decisions);
  };

  return (
    <div
      className="alert-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inbox-dialog-title"
      onClick={onCancel}
    >
      <div className="alert-dialog series-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="series-dialog-header">
          <div>
            <h2 id="inbox-dialog-title" className="alert-title">
              {t.inboxDialogTitle}
            </h2>
            <p className="alert-body" style={{ marginTop: "3px" }}>
              {t.inboxDialogSubtitle}
            </p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={onCancel}>
            ✕
          </button>
        </div>

        {preview.suggestedNoisePrefix && (
          <div className="permission-banner" style={{ padding: "8px 12px" }}>
            <span className="muted-note" style={{ color: "var(--color-text-primary)" }}>
              {t.inboxSuggestedPrefixLabel}:{" "}
              <strong style={{ fontFamily: "var(--font-mono)" }}>
                {preview.suggestedNoisePrefix}
              </strong>
            </span>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void onAddIgnoredPrefix(preview.suggestedNoisePrefix ?? "")}
            >
              {t.inboxStripAndSavePrefix}
            </button>
          </div>
        )}

        <div className="series-inline-controls">
          <input
            type="text"
            className="input-field is-mono"
            style={{ flex: 1 }}
            value={customPrefixInput}
            placeholder={t.inboxCustomPrefixPlaceholder}
            onChange={(e) => setCustomPrefixInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && customPrefixInput.trim()) {
                const val = customPrefixInput;
                setCustomPrefixInput("");
                void onAddIgnoredPrefix(val);
              }
            }}
          />
          <button
            type="button"
            className="btn"
            disabled={!customPrefixInput.trim()}
            onClick={() => {
              const val = customPrefixInput;
              setCustomPrefixInput("");
              void onAddIgnoredPrefix(val);
            }}
          >
            {t.inboxAddPrefixAction}
          </button>
        </div>

        {preview.ignoredRootPrefixes && preview.ignoredRootPrefixes.length > 0 && (
          <div className="series-pills-row" style={{ marginTop: "-2px" }}>
            {preview.ignoredRootPrefixes.map((pref) => (
              <button
                key={pref}
                type="button"
                className="series-pill"
                title={t.cancelAction}
                onClick={() => void onRemoveIgnoredPrefix(pref)}
              >
                <span>{pref}</span>
                <span className="series-pill-count">×</span>
              </button>
            ))}
          </div>
        )}

        <div className="grouped-tray" style={{ maxHeight: "320px", overflowY: "auto" }}>
          {preview.groups.map((g) => {
            const d = drafts[g.normalizedKeyword];
            if (!d) return null;

            return (
              <div key={g.normalizedKeyword} className="trim-category-block">
                <div className="series-item-row" style={{ padding: 0 }}>
                  <div className="series-item-info">
                    <span className="series-item-name">
                      {g.displayKeyword}{" "}
                      <span className="trim-category-count">
                        ({g.filenames.length}{" "}
                        {language === "en"
                          ? g.filenames.length > 1
                            ? "files"
                            : "file"
                          : g.filenames.length > 1
                            ? "fichiers"
                            : "fichier"}
                        )
                      </span>
                    </span>
                    <span className="form-row-hint" style={{ fontFamily: "var(--font-mono)" }}>
                      {g.filenames.slice(0, 2).join(", ")}
                      {g.filenames.length > 2 ? ` +${g.filenames.length - 2}` : ""}
                    </span>
                  </div>
                </div>

                <div className="series-inline-controls" style={{ flexWrap: "wrap" }}>
                  <select
                    className="select-field"
                    value={d.mode}
                    onChange={(e) =>
                      updateDraft(g.normalizedKeyword, {
                        mode: e.target.value as GroupDraft["mode"],
                      })
                    }
                  >
                    {preview.availableSubfolders.length > 0 && (
                      <option value="moveToExisting">{t.inboxModeExisting}</option>
                    )}
                    <option value="createAndMove">{t.inboxModeCreate}</option>
                    <option value="skip">{t.inboxModeSkip}</option>
                  </select>

                  {d.mode === "moveToExisting" && (
                    <select
                      className="select-field"
                      style={{ flex: 1, minWidth: "160px" }}
                      value={d.existingTarget}
                      onChange={(e) =>
                        updateDraft(g.normalizedKeyword, { existingTarget: e.target.value })
                      }
                    >
                      {preview.availableSubfolders.map((sub) => (
                        <option key={sub} value={sub}>
                          {sub}
                        </option>
                      ))}
                    </select>
                  )}

                  {d.mode === "createAndMove" && (
                    <input
                      type="text"
                      className="input-field is-mono"
                      style={{ flex: 1, minWidth: "160px" }}
                      value={d.newFolderName}
                      placeholder={t.inboxNewFolderPlaceholder}
                      onChange={(e) =>
                        updateDraft(g.normalizedKeyword, { newFolderName: e.target.value })
                      }
                    />
                  )}
                </div>

                {d.mode !== "skip" && (
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={d.rememberRoute}
                      onChange={(e) =>
                        updateDraft(g.normalizedKeyword, { rememberRoute: e.target.checked })
                      }
                    />
                    <span
                      className="form-row-hint"
                      style={{ color: "var(--color-text-secondary)" }}
                    >
                      {t.inboxRememberRouteLabel}
                    </span>
                  </label>
                )}
              </div>
            );
          })}
        </div>

        <div className="alert-buttons">
          <button type="button" className="btn" onClick={onCancel}>
            {t.cancelAction}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={activeFileCount === 0}
            onClick={handleApply}
          >
            {t.inboxApplyButton} ({activeFileCount})
          </button>
        </div>
      </div>
    </div>
  );
}
