import { useEffect, useMemo, useState } from "react";
import type { TranslationCatalog } from "../i18n";
import { formatPrimaryShortcut, splitPathSegments } from "../utils/platform";
import { APP_VERSION } from "../utils/updateChecker";
import { SfIcon } from "./SfIcons";
import type {
  AIIndexProgressDTO,
  AppSnapshot,
  DiscoveredSubfolderDTO,
  FolderRuleDTO,
} from "../types/domain";

interface SidebarProps {
  width: number;
  snapshot: AppSnapshot;
  t: TranslationCatalog;
  selectedRuleID: string | null;
  selectedSubfolderPath: string | null;
  hasUpdateAvailable: boolean;
  aiProgress?: AIIndexProgressDTO | null;
  onToggleAIIndexPaused?: (paused: boolean) => void;
  onSelectRule: (id: string) => void;
  onSelectSubfolder: (ruleID: string, relativePath: string | null) => void;
  onRuleContextMenu: (event: React.MouseEvent, rule: FolderRuleDTO) => void;
  onAddFolder: () => void;
  onToggleGlobalPause: () => void;
  onOpenSettings: () => void;
}

interface SubfolderTreeNode {
  name: string;
  relativePath: string;
  mediaFileCount: number;
  children: SubfolderTreeNode[];
}

function rollupNodeMediaCounts(nodes: SubfolderTreeNode[]): number {
  let sum = 0;
  for (const node of nodes) {
    const childrenSum = rollupNodeMediaCounts(node.children);
    if (node.mediaFileCount === 0 && childrenSum > 0) {
      node.mediaFileCount = childrenSum;
    }
    sum += node.mediaFileCount;
  }
  return sum;
}

function buildSubfolderTree(subfolders: DiscoveredSubfolderDTO[]): SubfolderTreeNode[] {
  const byPath = new Map<string, SubfolderTreeNode>();
  const roots: SubfolderTreeNode[] = [];

  const sorted = [...subfolders].sort((a, b) =>
    a.relativePath.localeCompare(b.relativePath, undefined, { numeric: true }),
  );

  for (const sub of sorted) {
    const parts = splitPathSegments(sub.relativePath);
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

  rollupNodeMediaCounts(roots);
  return roots;
}

function FolderGlyph() {
  return <SfIcon name="folder" size={15} />;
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
  hasUpdateAvailable,
  aiProgress,
  onToggleAIIndexPaused,
  onSelectRule,
  onSelectSubfolder,
  onRuleContextMenu,
  onAddFolder,
  onToggleGlobalPause,
  onOpenSettings,
}: SidebarProps) {
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() =>
    selectedRuleID ? new Set([`rule:${selectedRuleID}`]) : new Set(),
  );

  // Keep sidebar tree disclosure synchronized whenever selectedRuleID or selectedSubfolderPath changes
  useEffect(() => {
    if (!selectedRuleID) return;
    setExpandedKeys((prev) => {
      const needed: string[] = [`rule:${selectedRuleID}`];
      if (selectedSubfolderPath) {
        const parts = splitPathSegments(selectedSubfolderPath);
        let acc = "";
        for (let i = 0; i < parts.length - 1; i += 1) {
          acc = acc ? `${acc}/${parts[i]}` : parts[i];
          needed.push(`sub:${selectedRuleID}:${acc}`);
        }
      }
      if (needed.every((k) => prev.has(k))) return prev;
      const next = new Set(prev);
      for (const k of needed) next.add(k);
      return next;
    });
  }, [selectedRuleID, selectedSubfolderPath]);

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
            role="option"
            aria-selected={isNodeSelected}
            className={`source-row source-row-sub ${isNodeSelected ? "is-selected" : ""}`}
            style={{ paddingLeft: `${12 + depth * 14}px` }}
            title={`${rule.folderName}/${node.relativePath}`}
            onClick={() => {
              if (hasChildren && !isExpanded) {
                setExpandedKeys((prev) => new Set(prev).add(nodeKey));
              }
              onSelectSubfolder(rule.id, node.relativePath);
            }}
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
    <aside className="sidebar" style={{ width: `${width}px` }} data-window-drag="true">
      <div className="sidebar-top" data-window-zoom="true">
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
            className="glass-icon-btn"
            title={t.addFolder}
            aria-label={t.addFolder}
            onClick={onAddFolder}
          >
            <SfIcon name="plus" size={15} />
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
        {aiProgress &&
          aiProgress.totalCount > 0 &&
          (aiProgress.isIndexing ||
            (aiProgress.isPaused && aiProgress.processedCount < aiProgress.totalCount)) && (
            <div className="sidebar-ai-progress" data-testid="sidebar-ai-progress">
              <div className="sidebar-ai-progress-top">
                <span className="sidebar-ai-progress-label">
                  <SfIcon name="sparkles" size={12} />
                  <span>
                    {aiProgress.isPaused ? t.aiProgressPausedLabel : t.aiProgressIndexingLabel}
                  </span>
                </span>
                <span className="sidebar-ai-progress-count">
                  {aiProgress.processedCount} / {aiProgress.totalCount}
                </span>
              </div>
              <div className="sidebar-ai-progress-track">
                <div
                  className="sidebar-ai-progress-fill"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((aiProgress.processedCount / aiProgress.totalCount) * 100),
                    )}%`,
                  }}
                />
              </div>
              {onToggleAIIndexPaused && (
                <button
                  type="button"
                  className="btn btn-quiet sidebar-ai-pause-btn"
                  data-testid="sidebar-ai-pause-btn"
                  onClick={() => onToggleAIIndexPaused(!aiProgress.isPaused)}
                >
                  {aiProgress.isPaused ? t.resumeAll : t.pauseAll}
                </button>
              )}
            </div>
          )}
        <button
          type="button"
          className="sidebar-settings-btn"
          title={`${t.settingsTitle} (${formatPrimaryShortcut(",")})`}
          onClick={onOpenSettings}
        >
          <span className="sidebar-settings-left">
            <SfIcon name="gearshape" size={15} />
            <span>{t.settingsTitle}</span>
            {hasUpdateAvailable && (
              <span className="sidebar-update-dot" aria-label={t.updateDownloadAction} />
            )}
          </span>
          <span className="sidebar-version-pill">v{APP_VERSION}</span>
        </button>
      </div>
    </aside>
  );
}
