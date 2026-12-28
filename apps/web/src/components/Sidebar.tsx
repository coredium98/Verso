import { useMemo, useState } from "react";
import type { TranslationCatalog } from "../i18n";
import { buildSubfolderTree, type SubfolderTreeNode } from "../utils/folderTree";
import { formatPrimaryShortcut, splitPathSegments } from "../utils/platform";
import { APP_VERSION } from "../utils/updateChecker";
import { folderDetail } from "../utils/windowState";
import { SfIcon } from "./SfIcons";
import { SidebarAlbums } from "./SidebarAlbums";
import type { AIIndexProgressDTO, AlbumDTO, AppSnapshot, FolderRuleDTO } from "../types/domain";
import { useChange } from "../hooks/useScopedState";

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
  selectedAlbumID: string | null;
  onSelectAlbum: (albumID: string) => void;
  onAlbumContextMenu: (event: React.MouseEvent, album: AlbumDTO) => void;
  onSelectSubfolder: (ruleID: string, relativePath: string | null) => void;
  onRuleContextMenu: (event: React.MouseEvent, rule: FolderRuleDTO) => void;
  onAddFolder: () => void;
  onToggleGlobalPause: () => void;
  onOpenSettings: () => void;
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

/** The folders to unfold so that this one is visible. */
function keysAbove(ruleID: string | null, subfolderPath: string | null): string[] {
  if (!ruleID) return [];
  const parents = splitPathSegments(subfolderPath ?? "").slice(0, -1);
  const paths = parents.map((_, index) => parents.slice(0, index + 1).join("/"));
  return [`rule:${ruleID}`, ...paths.map((path) => `sub:${ruleID}:${path}`)];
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
  selectedAlbumID,
  onSelectAlbum,
  onAlbumContextMenu,
  onSelectSubfolder,
  onRuleContextMenu,
  onAddFolder,
  onToggleGlobalPause,
  onOpenSettings,
}: SidebarProps) {
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(
    () => new Set(keysAbove(selectedRuleID, selectedSubfolderPath)),
  );
  // The folder that opens is always visible in the tree.
  useChange(`${selectedRuleID ?? ""}::${selectedSubfolderPath ?? ""}`, () =>
    setExpandedKeys(
      (keys) => new Set([...keys, ...keysAbove(selectedRuleID, selectedSubfolderPath)]),
    ),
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
    <aside className="sidebar" style={{ width: `${width}px` }}>
      <div className="sidebar-top">
        <div
          className="wordmark"
          title={snapshot.isGloballyPaused ? t.statusPaused : t.statusWatching}
        >
          <span className={`status-led ${snapshot.isGloballyPaused ? "is-paused" : ""}`} />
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
                  <span className="source-count">{folderDetail(rule, t)}</span>
                </div>

                {hasSubfolders && isExpanded && (
                  <div className="source-tree-children">{renderTreeNodes(rule, treeNodes, 1)}</div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <SidebarAlbums
        albums={snapshot.albums}
        selectedAlbumID={selectedAlbumID}
        t={t}
        onSelect={onSelectAlbum}
        onContextMenu={onAlbumContextMenu}
      />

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
