import type { TranslationCatalog } from "../../i18n/types";
import type { FolderRuleDTO } from "../../types/domain";
import { hasAppleServices } from "../../utils/platform";

interface WorkbenchBannersProps {
  rule: FolderRuleDTO;
  t: TranslationCatalog;
  onReauthorizeFolder: (ruleID: string) => void;
  onOpenPrivacySettings: () => void;
  onOpenRootInbox: (ruleID: string) => void;
}

/** What needs the person before the folder can be organized. */
export function WorkbenchBanners({
  rule,
  t,
  onReauthorizeFolder,
  onOpenPrivacySettings,
  onOpenRootInbox,
}: WorkbenchBannersProps) {
  if (rule.needsPermission) {
    return (
      <div className="permission-banner" role="alert">
        <span className="muted-note" style={{ color: "var(--color-text-primary)" }}>
          {t.permissionBannerBody}
        </span>
        <div className="pane-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onReauthorizeFolder(rule.id)}
          >
            {t.reauthorizeFolderAction}
          </button>
          {hasAppleServices() && (
            <button type="button" className="btn" onClick={onOpenPrivacySettings}>
              {t.openPrivacySettingsAction}
            </button>
          )}
        </div>
      </div>
    );
  }
  if (rule.targetMode !== "subfolders" || !rule.rootInboxCount) return null;
  return (
    <div className="permission-banner" role="status">
      <span className="muted-note" style={{ color: "var(--color-text-primary)" }}>
        {t.inboxDialogTitle} ({rule.rootInboxCount})
      </span>
      <button type="button" className="btn btn-primary" onClick={() => onOpenRootInbox(rule.id)}>
        {t.inboxBannerAction}
      </button>
    </div>
  );
}
