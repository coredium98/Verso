import type { TranslationCatalog } from "../../i18n/types";
import type { FolderRuleDTO } from "../../types/domain";

interface WorkbenchBannersProps {
  rule: FolderRuleDTO;
  t: TranslationCatalog;
  onReauthorizeFolder: (ruleID: string) => void;
  onOpenRootInbox: (ruleID: string) => void;
}

/** What needs the person before the folder can be organized. */
export function WorkbenchBanners({
  rule,
  t,
  onReauthorizeFolder,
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
        </div>
      </div>
    );
  }
  const waiting = rule.rootInboxCount ?? 0;
  const count = waiting || (rule.rootStayingCount ?? 0);
  if (rule.targetMode !== "subfolders" || count === 0) return null;
  return (
    <div className="permission-banner" role="status">
      <span className="muted-note" style={{ color: "var(--color-text-primary)" }}>
        {waiting > 0 ? t.inboxDialogTitle : t.inboxStayingTitle} ({count})
      </span>
      <button
        type="button"
        className={waiting > 0 ? "btn btn-primary" : "btn"}
        onClick={() => onOpenRootInbox(rule.id)}
      >
        {t.inboxBannerAction}
      </button>
    </div>
  );
}
