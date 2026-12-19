import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ActivityAndInspector } from "../components/ActivityAndInspector";
import { RuleWorkbench } from "../components/RuleWorkbench";
import { Sidebar } from "../components/Sidebar";
import { frCatalog } from "../i18n/fr";
import type { AppSnapshot } from "../types/domain";
import { isWindowDragCandidate, shouldZoomWindowOnDoubleClick } from "../utils/windowChrome";

afterEach(() => {
  cleanup();
});

const realSnapshotFixture: AppSnapshot = {
  version: "0.6.1",
  isGloballyPaused: false,
  launchAtLoginEnabled: false,
  showMenuBarExtra: true,
  uiLanguage: "fr",
  rules: [
    {
      id: "rule-1",
      folderPath: "/Volumes/Archive/Numerisation photo",
      folderName: "Numerisation photo",
      isEnabled: true,
      targetMode: "subfolders",
      customPrefix: "",
      effectiveDirectPrefix: "Numerisation photo",
      separator: "-",
      zeroPadDigits: 3,
      counterScope: "perPrefix",
      mediaFilter: "photosAndVideos",
      lowercaseExtension: false,
      includeNestedSubfolders: true,
      knownPrefixes: [],
      directNextSequencePreview: "Numerisation photo-001",
      discoveredSubfolders: [
        {
          relativePath: "1990s/1995 - Été",
          folderName: "1995 - Été",
          effectivePrefix: "1995 - Été",
          customPrefix: "",
          isPaused: false,
          counterScopeOverride: null,
          knownPrefixes: ["1995 - Été"],
          mediaFileCount: 11,
          nextSequencePreview: "1995 - Été-012",
        },
      ],
    },
  ],
  recentActivity: [
    {
      id: "act-1",
      ruleID: "rule-1",
      directoryPath: "/Volumes/Archive/Numerisation photo/1990s/1995 - Été",
      originalFilename: "596295-4.tif",
      newFilename: "1995 - Été-004.tif",
      appliedPrefix: "1995 - Été",
      sequenceNumber: 4,
      timestamp: "2026-12-18T19:00:00Z",
      destinationPath: "/Volumes/Archive/Numerisation photo/1990s/1995 - Été/1995 - Été-004.tif",
    },
  ],
};

const noop = () => {};

describe("Apple macOS HIG window drag, resize perimeter, and double-click zoom surfaces (real DOM)", () => {
  it("allows dragging and zooming on unified toolbar, sidebar chrome, and inspector chrome while protecting top/bottom resize borders and interactive controls", () => {
    const { container } = render(
      <div className="workbench-shell">
        <Sidebar
          width={248}
          snapshot={realSnapshotFixture}
          t={frCatalog}
          selectedRuleID="rule-1"
          selectedSubfolderPath={null}
          hasUpdateAvailable={false}
          onSelectRule={noop}
          onSelectSubfolder={noop}
          onRuleContextMenu={noop}
          onAddFolder={noop}
          onToggleGlobalPause={noop}
          onOpenSettings={noop}
        />
        <div className="split-divider" role="separator" aria-orientation="vertical" />
        <RuleWorkbench
          rule={realSnapshotFixture.rules[0] ?? null}
          activeTab="overview"
          onChangeTab={noop}
          viewMode="icons"
          onChangeViewMode={noop}
          selectedSubfolderPath={null}
          onSelectSubfolderPath={noop}
          language="fr"
          t={frCatalog}
          sidebarCollapsed={false}
          inspectorCollapsed={false}
          undoBatchCount={1}
          onUndoLatest={noop}
          onQuickLook={noop}
          onStatusNotice={noop}
          onError={noop}
          onToggleSidebar={noop}
          onToggleInspector={noop}
          onAddFolder={noop}
          onUpdateRule={noop}
          onRequestRemoveRule={noop}
          onScanNow={noop}
          onTrimSpaces={noop}
          onCapitalizeFolders={noop}
          onNumberExisting={noop}
          onNumberExistingSubfolder={noop}
          onOpenRootInbox={noop}
          onCreateSubfolder={noop}
          onReauthorizeFolder={noop}
          onOpenPrivacySettings={noop}
          onRevealPath={noop}
          onCopyPath={noop}
          onSaveSubfolderOverride={noop}
          onResetSubfolderOverride={noop}
          onOpenSeriesOrganizer={noop}
          onSubfolderContextMenu={noop}
        />
        <ActivityAndInspector
          width={300}
          activity={realSnapshotFixture.recentActivity}
          selectedActivityID="act-1"
          inspectedMetadata={{
            filePath: "/Volumes/Archive/Numerisation photo/1990s/1995 - Été/1995 - Été-004.tif",
            filename: "1995 - Été-004.tif",
            mediaKind: "photo",
            fileSizeBytes: 67_900_000,
            pixelWidth: 4064,
            pixelHeight: 5839,
          }}
          t={frCatalog}
          onSelectActivity={noop}
          onQuickLook={noop}
          onActivityContextMenu={noop}
          onClearActivity={noop}
          onUndoRename={noop}
          onRevealPath={noop}
        />
      </div>,
    );

    const topbar = container.querySelector(".pane-topbar");
    const paneTitle = container.querySelector(".pane-title");
    const sidebar = container.querySelector("aside.sidebar");
    const wordmark = container.querySelector(".wordmark");
    const rightRail = container.querySelector("aside.right-rail");
    const splitDivider = container.querySelector(".split-divider");

    expect(topbar).toBeTruthy();
    expect(paneTitle).toBeTruthy();
    expect(sidebar).toBeTruthy();
    expect(wordmark).toBeTruthy();
    expect(rightRail).toBeTruthy();
    expect(splitDivider).toBeTruthy();

    const basePoint = {
      button: 0,
      defaultPrevented: false,
      clientX: 480,
      clientY: 44,
      viewportWidth: 1160,
      viewportHeight: 760,
      isFullscreen: false,
    };

    // 1. Top, bottom, left, right 6px resize edges must NEVER be hijacked by window drag
    expect(isWindowDragCandidate({ ...basePoint, target: topbar, clientY: 2 })).toBe(false);
    expect(isWindowDragCandidate({ ...basePoint, target: topbar, clientY: 6 })).toBe(false);
    expect(isWindowDragCandidate({ ...basePoint, target: sidebar, clientY: 758 })).toBe(false);
    expect(isWindowDragCandidate({ ...basePoint, target: sidebar, clientX: 3 })).toBe(false);
    expect(isWindowDragCandidate({ ...basePoint, target: rightRail, clientX: 1157 })).toBe(false);

    // 2. Unified toolbar background & folder heading drag + double-click zoom cleanly
    expect(isWindowDragCandidate({ ...basePoint, target: topbar })).toBe(true);
    expect(isWindowDragCandidate({ ...basePoint, target: paneTitle })).toBe(true);
    expect(shouldZoomWindowOnDoubleClick({ ...basePoint, target: topbar })).toBe(true);
    expect(shouldZoomWindowOnDoubleClick({ ...basePoint, target: paneTitle })).toBe(true);

    // 3. Sidebar chrome (wordmark, top inset, empty background) & Right Inspector chrome drag cleanly
    expect(isWindowDragCandidate({ ...basePoint, target: wordmark, clientX: 60 })).toBe(true);
    expect(shouldZoomWindowOnDoubleClick({ ...basePoint, target: wordmark, clientX: 60 })).toBe(
      true,
    );
    expect(
      isWindowDragCandidate({ ...basePoint, target: sidebar, clientX: 80, clientY: 500 }),
    ).toBe(true);
    expect(
      isWindowDragCandidate({ ...basePoint, target: rightRail, clientX: 1020, clientY: 40 }),
    ).toBe(true);
    expect(
      shouldZoomWindowOnDoubleClick({
        ...basePoint,
        target: rightRail,
        clientX: 1020,
        clientY: 40,
      }),
    ).toBe(true);

    // 4. Fullscreen mode disables window drag & titlebar zoom
    expect(isWindowDragCandidate({ ...basePoint, target: topbar, isFullscreen: true })).toBe(false);
    expect(
      shouldZoomWindowOnDoubleClick({ ...basePoint, target: topbar, isFullscreen: true }),
    ).toBe(false);

    // 5. Interactive buttons, tabs, switches, folder rows, split dividers, and metadata values never start window drag
    const overviewTab = screen.getByRole("tab", { name: frCatalog.tabOverview });
    const scanButton = screen.getByRole("button", { name: frCatalog.scanNow });
    const activeSwitch = screen.getByRole("switch");
    const folderOptions = screen.getAllByRole("option");
    const metaValue = container.querySelector(".meta-val");

    expect(isWindowDragCandidate({ ...basePoint, target: overviewTab })).toBe(false);
    expect(isWindowDragCandidate({ ...basePoint, target: scanButton })).toBe(false);
    expect(isWindowDragCandidate({ ...basePoint, target: activeSwitch })).toBe(false);
    expect(isWindowDragCandidate({ ...basePoint, target: splitDivider })).toBe(false);
    expect(isWindowDragCandidate({ ...basePoint, target: metaValue })).toBe(false);
    for (const opt of folderOptions) {
      expect(isWindowDragCandidate({ ...basePoint, target: opt, clientY: 160 })).toBe(false);
    }
  });
});
