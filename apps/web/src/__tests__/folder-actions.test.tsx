import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RuleWorkbench } from "../components/RuleWorkbench";
import { enCatalog } from "../i18n/en";
import { frCatalog } from "../i18n/fr";
import type { FolderRuleDTO } from "../types/domain";
import { folderActions } from "../utils/folderActions";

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
  photoCount: 0,
  discoveredSubfolders: [],
  folderTree: [],
  rememberedFolders: {},
};
const directRule: FolderRuleDTO = { ...rule, id: "rule-2", targetMode: "directFolder" };

const noop = () => {};

describe("the actions of a folder", () => {
  it("offers only the actions that fit the folder", () => {
    const ids = (target: FolderRuleDTO) => folderActions(target, enCatalog).map((a) => a.id);
    expect(ids(rule)).toContain("capitalizeFolders");
    expect(ids(directRule)).not.toContain("capitalizeFolders");
    const title = (isEnabled: boolean) =>
      folderActions({ ...rule, isEnabled }, enCatalog).find((a) => a.id === "togglePause")?.title;
    expect(title(true)).toBe(enCatalog.pauseRuleAction);
    expect(title(false)).toBe(enCatalog.resumeRuleAction);
  });

  it("runs them from the toolbar", () => {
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
        nextUndo="rename"
        onUndo={noop}
        onQuickLook={noop}
        runCommand={async () => null}
        onStatusNotice={noop}
        onError={noop}
        onToggleSidebar={noop}
        onToggleInspector={noop}
        onAddFolder={noop}
        onUpdateRule={noop}
        onForgetFolder={() => {}}
        onNumberExistingSubfolder={noop}
        onOpenRootInbox={noop}
        onCreateSubfolder={async () => true}
        onReauthorizeFolder={noop}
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
