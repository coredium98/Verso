import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RuleWorkbench } from "../components/RuleWorkbench";
import { enCatalog } from "../i18n/en";
import { frCatalog } from "../i18n/fr";
import type { FolderRuleDTO } from "../types/domain";
import { folderActions, sidebarFolders, windowSubtitle } from "../utils/windowState";

afterEach(cleanup);

const rule: FolderRuleDTO = {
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
};
const directRule: FolderRuleDTO = { ...rule, id: "rule-2", targetMode: "directFolder" };

const noop = () => {};

describe("What the window around the interface shows", () => {
  it("builds the sidebar with the folders between a watched folder and its photos", () => {
    const [folder] = sidebarFolders([rule], frCatalog);
    expect(folder).toMatchObject({
      id: "rule-1",
      relativePath: null,
      detail: "1",
      isPaused: false,
    });
    expect(folder.children).toHaveLength(1);
    expect(folder.children[0]).toMatchObject({ id: "rule-1/1990s", name: "1990s", detail: "11" });
    expect(folder.children[0].children[0]).toMatchObject({
      id: "rule-1/1990s/1995 - Été",
      ruleID: "rule-1",
      relativePath: "1990s/1995 - Été",
    });
  });

  it("offers only the actions that fit the folder", () => {
    const ids = (target: FolderRuleDTO) => folderActions(target, enCatalog).map((a) => a.id);
    expect(ids(rule)).toContain("capitalizeFolders");
    expect(ids(directRule)).not.toContain("capitalizeFolders");
    const title = (isEnabled: boolean) =>
      folderActions({ ...rule, isEnabled }, enCatalog).find((a) => a.id === "togglePause")?.title;
    expect(title(true)).toBe(enCatalog.pauseRuleAction);
    expect(title(false)).toBe(enCatalog.resumeRuleAction);
  });

  it("shows the end of the open path, and the next number of a folder that holds photos", () => {
    expect(windowSubtitle(rule, "1990s/1995 - Été", frCatalog)).toBe(
      "Archive / Numerisation photo / 1990s / 1995 - Été",
    );
    expect(windowSubtitle(directRule, null, enCatalog)).toContain("Numerisation photo-001");
  });

  it("runs the same actions from the toolbar drawn by the interface, as on Windows", () => {
    const chosen: string[] = [];
    render(
      <RuleWorkbench
        rule={rule}
        albums={[]}
        lives={{ birthYears: {}, deathYears: {} }}
        album={null}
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
        runCommand={async () => null}
        onStatusNotice={noop}
        onError={noop}
        onToggleSidebar={noop}
        onToggleInspector={noop}
        onAddFolder={noop}
        onUpdateRule={noop}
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
        onFolderAction={(action, target) => chosen.push(`${action} ${target.id}`)}
      />,
    );
    const more = screen.getByRole("button", { name: frCatalog.moreActionsTooltip });
    const press = () => {
      fireEvent.mouseDown(more);
      fireEvent.click(more);
    };
    press();
    press();
    expect(screen.queryByRole("menu")).toBeNull();
    press();
    const items = screen.getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual(
      folderActions(rule, frCatalog).map((a) => a.title),
    );
    fireEvent.click(items[items.length - 1]);
    fireEvent.click(screen.getByRole("switch"));
    expect(chosen).toEqual(["remove rule-1", "togglePause rule-1"]);
  });
});
