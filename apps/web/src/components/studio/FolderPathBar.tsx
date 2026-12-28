import type { TranslationCatalog } from "../../i18n/types";
import { SfIcon } from "../SfIcons";

interface FolderPathBarProps {
  folderName: string;
  relativePath: string | null;
  t: TranslationCatalog;
  onOpen: (relativePath: string | null) => void;
}

/** The open folder and those above it. Each one opens with a click. */
export function FolderPathBar({ folderName, relativePath, t, onOpen }: FolderPathBarProps) {
  const segments = (relativePath ?? "").split("/").filter(Boolean);
  return (
    <nav
      className="finder-path-bar"
      aria-label={t.studioFolderLabel}
      title={[folderName, ...segments].join("/")}
    >
      <button
        type="button"
        className={`finder-path-crumb ${segments.length === 0 ? "is-current" : ""}`}
        onClick={() => onOpen(null)}
      >
        <SfIcon name="folder" size={13} />
        <span>{folderName}</span>
      </button>
      {segments.map((segment, index) => {
        const path = segments.slice(0, index + 1).join("/");
        return (
          <span key={path} className="finder-path-segment">
            <SfIcon name="chevron.right" size={10} />
            <button
              type="button"
              className={`finder-path-crumb ${index === segments.length - 1 ? "is-current" : ""}`}
              onClick={() => onOpen(path)}
            >
              <span>{segment}</span>
            </button>
          </span>
        );
      })}
    </nav>
  );
}
