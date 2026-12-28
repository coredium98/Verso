import { useRef } from "react";
import { useScopedState } from "../../hooks/useScopedState";
import type { TranslationCatalog } from "../../i18n/types";
import type { FolderRuleDTO } from "../../types/domain";

interface DirectPrefixFieldProps {
  rule: FolderRuleDTO;
  t: TranslationCatalog;
  onChange: (customPrefix: string) => void;
}

/** The start of the file names. The change is saved when the field loses the focus. */
export function DirectPrefixField({ rule, t, onChange }: DirectPrefixFieldProps) {
  const current = rule.effectiveDirectPrefix;
  const [draft, setDraft] = useScopedState(`${rule.id}::${current}`, current);
  const isCancelledRef = useRef(false);

  const commit = () => {
    if (isCancelledRef.current) {
      isCancelledRef.current = false;
      return;
    }
    const prefix = draft.trim();
    if (prefix === current) return;
    // An empty field, or the prefix found in the folder, means "automatic".
    const automatic = rule.directDetectedPrefix || rule.folderName;
    const customPrefix = prefix === automatic ? "" : prefix;
    if (customPrefix === rule.customPrefix) setDraft(current);
    else onChange(customPrefix);
  };

  return (
    <div className="pattern-input-wrap">
      <input
        id="direct-prefix-input"
        type="text"
        className="input-field is-mono"
        style={{ width: "200px" }}
        value={draft}
        placeholder={rule.folderName}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            event.preventDefault();
            isCancelledRef.current = true;
            setDraft(current);
            event.currentTarget.blur();
          }
        }}
      />
      {rule.isDirectPatternAutoDetected && <span className="auto-tag">{t.autoDetectedTag}</span>}
    </div>
  );
}
