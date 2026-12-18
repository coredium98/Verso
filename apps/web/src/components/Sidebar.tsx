import { useMemo, useState } from "react";
import type { TranslationCatalog } from "../i18n";
import type {
  AppSnapshot,
  DiscoveredSubfolderDTO,
  FolderRuleDTO,
  UILanguage,
} from "../types/domain";

interface SidebarProps {
  width: number;
  snapshot: AppSnapshot;
  t: TranslationCatalog;
  selectedRuleID: string | null;
  selectedSubfolderPath: string | null;
  onSelectRule: (id: string) => void;
  onSelectSubfolder: (ruleID: string, relativePath: string | null) => void;
  onRuleContextMenu: (event: React.MouseEvent, rule: FolderRuleDTO) => void;
  onAddFolder: () => void;
  onToggleGlobalPause: () => void;
  onToggleShowMenuBarExtra: (visible: boolean) => void;
  onToggleLaunchAtLogin: (enabled: boolean) => void;
  onChangeLanguage: (lang: UILanguage) => void;
}

interface SubfolderTreeNode {
  name: string;
  relativePath: string;
  mediaFileCount: number;
  children: SubfolderTreeNode[];
}

function buildSubfolderTree(subfolders: DiscoveredSubfolderDTO[]): SubfolderTreeNode[] {
  const byPath = new Map<string, SubfolderTreeNode>();
  const roots: SubfolderTreeNode[] = [];

  const sorted = [...subfolders].sort((a, b) =>
    a.relativePath.localeCompare(b.relativePath, undefined, { numeric: true }),
  );

  for (const sub of sorted) {
    const parts = sub.relativePath.split("/").filter(Boolean);
    let currentPath = "";
    let parentList = roots;

    parts.forEach((segment, idx) => {
      currentPath = currentPath ? `${currentPath}/${segment}` : segment;
      const isLeaf = idx === parts.length - 1;
      let node = byPath.get(currentPath);
      if (!node) {
        node = {
          name: segment,
          relativePath: currentPath,
          mediaFileCount: isLeaf ? sub.mediaFileCount : 0,
          children: [],
        };
        byPath.set(currentPath, node);
        parentList.push(node);
      } else if (isLeaf) {
        node.mediaFileCount = sub.mediaFileCount;
      }
      parentList = node.children;
    });
  }

  return roots;
}

function FolderGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M2 4.25C2 3.56 2.56 3 3.25 3H6.1L7.5 4.5H12.75C13.44 4.5 14 5.06 14 5.75V11.75C14 12.44 13.44 13 12.75 13H3.25C2.56 13 2 12.44 2 11.75V4.25Z"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronGlyph({ expanded }: { expanded: boolean }) {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 12 12"
      fill="none"
      aria-hidden="true"
      className={`source-chevron ${expanded ? "is-expanded" : ""}`}
    >
      <path
        d="M4.25 2.5L7.75 6L4.25 9.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Sidebar({
  width,
  snapshot,
  t,
  selectedRuleID,
  selectedSubfolderPath,
  onSelectRule,
  onSelectSubfolder,
  onRuleContextMenu,
  onAddFolder,
  onToggleGlobalPause,
  onToggleShowMenuBarExtra,
  onToggleLaunchAtLogin,
  onChangeLanguage,
}: SidebarProps) {
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() =>
    selectedRuleID ? new Set([`rule:${selectedRuleID}`]) : new Set(),
  );

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const ruleTrees = useMemo(() => {
    const map = new Map<string, SubfolderTreeNode[]>();
    for (const rule of snapshot.rules) {
      map.set(rule.id, buildSubfolderTree(rule.discoveredSubfolders));
    }
    return map;
  }, [snapshot.rules]);

  const handleListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (snapshot.rules.length === 0) return;
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;

    event.preventDefault();
    const currentIndex = snapshot.rules.findIndex((r) => r.id === selectedRuleID);
    const delta = event.key === "ArrowDown" ? 1 : -1;
    const nextIndex =
      currentIndex < 0 ? 0 : (currentIndex + delta + snapshot.rules.length) % snapshot.rules.length;
    onSelectRule(snapshot.rules[nextIndex].id);
  };

  const renderTreeNodes = (rule: FolderRuleDTO, nodes: SubfolderTreeNode[], depth: number) => {
    return nodes.map((node) => {
      const nodeKey = `sub:${rule.id}:${node.relativePath}`;
      const hasChildren = node.children.length > 0;
      const isExpanded = expandedKeys.has(nodeKey);
      const isNodeSelected =
        rule.id === selectedRuleID && selectedSubfolderPath === node.relativePath;

      return (
        <div key={nodeKey} className="source-tree-group">
          <div
            className={`source-row source-row-sub ${isNodeSelected ? "is-selected" : ""}`}
            style={{ paddingLeft: `${12 + depth * 14}px` }}
            title={`${rule.folderName}/${node.relativePath}`}
            onClick={() => onSelectSubfolder(rule.id, node.relativePath)}
          >
            <span className="source-row-leading">
              {hasChildren ? (
                <button
                  type="button"
                  className="source-disclosure-btn"
                  aria-label={isExpanded ? "Collapse" : "Expand"}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleExpand(nodeKey);
                  }}
                >
                  <ChevronGlyph expanded={isExpanded} />
                </button>
              ) : (
                <span className="source-disclosure-spacer" />
              )}
              <span className="source-icon">
                <FolderGlyph />
              </span>
              <span className="source-name">{node.name}</span>
            </span>
            {node.mediaFileCount > 0 && <span className="source-count">{node.mediaFileCount}</span>}
          </div>
          {hasChildren && isExpanded && (
            <div className="source-tree-children">
              {renderTreeNodes(rule, node.children, depth + 1)}
            </div>
          )}
        </div>
      );
    });
  };

  return (
    <aside className="sidebar" style={{ width: `${width}px` }}>
      <div className="sidebar-top">
        <div
          className="wordmark"
          title={snapshot.isGloballyPaused ? t.statusPaused : t.statusWatching}
        >
          <span className={`safelight-led ${snapshot.isGloballyPaused ? "is-paused" : ""}`} />
          <span>{t.appName}</span>
        </div>
        <button type="button" className="btn btn-quiet" onClick={onToggleGlobalPause}>
          {snapshot.isGloballyPaused ? t.resumeAll : t.pauseAll}
        </button>
      </div>

      <div className="sidebar-section">
        <div className="sidebar-section-header">
          <span className="sidebar-section-title">{t.watchedFolders}</span>
          <button
            type="button"
            className="btn btn-quiet"
            title={t.addFolder}
            aria-label={t.addFolder}
            onClick={onAddFolder}
          >
            +
          </button>
        </div>

        <div className="source-list" role="listbox" tabIndex={0} onKeyDown={handleListKeyDown}>
          {snapshot.rules.map((rule: FolderRuleDTO) => {
            const isParentSelected = rule.id === selectedRuleID && selectedSubfolderPath === null;
            const treeNodes = ruleTrees.get(rule.id) ?? [];
            const hasSubfolders = treeNodes.length > 0;
            const ruleKey = `rule:${rule.id}`;
            const isExpanded = expandedKeys.has(ruleKey);
            const trailingValue =
              rule.targetMode === "subfolders"
                ? String(rule.discoveredSubfolders.length)
                : rule.directNextSequencePreview;

            return (
              <div key={rule.id} className="source-tree-group">
                <div
                  role="option"
                  aria-selected={isParentSelected}
                  title={rule.folderPath}
                  className={`source-row ${isParentSelected ? "is-selected" : ""} ${rule.isEnabled ? "" : "is-paused"}`}
                  onClick={() => onSelectSubfolder(rule.id, null)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelectRule(rule.id);
                    onRuleContextMenu(e, rule);
                  }}
                >
                  <span className="source-row-leading">
                    {hasSubfolders ? (
                      <button
                        type="button"
                        className="source-disclosure-btn"
                        aria-label={isExpanded ? "Collapse" : "Expand"}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpand(ruleKey);
                        }}
                      >
                        <ChevronGlyph expanded={isExpanded} />
                      </button>
                    ) : (
                      <span className="source-disclosure-spacer" />
                    )}
                    <span className="source-icon">
                      <FolderGlyph />
                    </span>
                    <span className="source-name">{rule.folderName}</span>
                  </span>
                  <span className="source-count">
                    {rule.isEnabled ? trailingValue : t.ruleDisabled}
                  </span>
                </div>

                {hasSubfolders && isExpanded && (
                  <div className="source-tree-children">{renderTreeNodes(rule, treeNodes, 1)}</div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="sidebar-footer">
        <div className="footer-row">
          <span>{t.showMenuBarExtra}</span>
          <button
            type="button"
            role="switch"
            aria-checked={snapshot.showMenuBarExtra}
            aria-label={t.showMenuBarExtra}
            className="mac-switch"
            onClick={() => onToggleShowMenuBarExtra(!snapshot.showMenuBarExtra)}
          >
            <span className="mac-switch-thumb" />
          </button>
        </div>

        <div className="footer-row">
          <span>{t.launchAtLogin}</span>
          <button
            type="button"
            role="switch"
            aria-checked={snapshot.launchAtLoginEnabled}
            aria-label={t.launchAtLogin}
            className="mac-switch"
            onClick={() => onToggleLaunchAtLogin(!snapshot.launchAtLoginEnabled)}
          >
            <span className="mac-switch-thumb" />
          </button>
        </div>

        <div className="footer-row">
          <span>{snapshot.uiLanguage === "en" ? "Language" : "Langue"}</span>
          <div className="segmented" role="group" aria-label="Language">
            <button
              type="button"
              className={`segment-btn ${snapshot.uiLanguage === "fr" ? "is-active" : ""}`}
              onClick={() => onChangeLanguage("fr")}
            >
              FR
            </button>
            <button
              type="button"
              className={`segment-btn ${snapshot.uiLanguage === "en" ? "is-active" : ""}`}
              onClick={() => onChangeLanguage("en")}
            >
              EN
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
