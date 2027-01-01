import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import type { NativeMenuActionEvent } from "../types/domain";
import { closeDrafts } from "../utils/draftStorage";
import { saveLayout } from "../utils/layoutStorage";
import { openArchive, type Archive } from "./archive";

// Windows has its own words for some things.
const t = getCatalog("en");
const two = ["1978/a.jpg", "1978/b.jpg"];

let archive: Archive;

/** Real photos in a real folder, in English, without any search for a new version of Verso. */
async function open(files: string[]) {
  archive = await openArchive(files);
  await archive.call("setLanguage", { language: "en" });
  await archive.call("setPreferences", { checksForUpdates: false });
}

async function openApp(files = two) {
  await open(files);
  render(<App />);
  // The title of the open folder: the sidebar shows its name a little earlier.
  await screen.findByRole("heading", { level: 1, name: "Archive" });
}

/** What the menus and the sidebar of the Mac app send to the interface. */
const choose = (event: NativeMenuActionEvent) =>
  act(async () => window.__VERSO_MENU_ACTION__?.(event));

const press = (key: string) => fireEvent.keyDown(window, { key, ctrlKey: true });
const snapshot = () => archive.call("getSnapshot", {});
const albumNames = async () => (await snapshot()).albums.map((album) => album.name);

beforeEach(() => {
  window.localStorage.clear();
  // The test browser gives no size to the grid, which then draws no photo.
  saveLayout("viewMode", "gallery");
});

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  closeDrafts();
  window.localStorage.clear();
  await archive?.close();
});

describe("the whole interface", () => {
  it("offers the cleanups of a new folder one after the other, then counts and undoes them", async () => {
    await openApp(["chalet/ a.jpg", "chalet/ b.jpg", "chalet/c.jpg"]);
    // The Mac app chooses the folder itself, then says that it was added.
    await choose({ action: "folderAdded", ruleID: archive.ruleID });
    await screen.findByRole("heading", { name: t.trimSpacesAutoOfferTitle });
    expect(await archive.names()).toContain("chalet/ a.jpg");
    fireEvent.click(screen.getByRole("button", { name: `${t.trimSpacesConfirmButton} (2)` }));

    await screen.findByRole("heading", { name: t.capitalizeFoldersAutoTitle });
    const cleaned = ["chalet/a.jpg", "chalet/b.jpg", "chalet/c.jpg"];
    expect(await archive.names()).toEqual(cleaned);
    screen.getByText("Cleaned 2 filename(s).");
    fireEvent.click(screen.getByRole("button", { name: t.cancelAction }));

    await screen.findByRole("heading", { name: t.numberExistingAutoTitle });
    expect(await archive.names()).toEqual(cleaned);
    fireEvent.click(screen.getByRole("button", { name: `${t.numberExistingConfirmButton} (3)` }));
    const done = "Numbered 3 existing file(s).";
    const notice = await screen.findByText(done);
    expect(await archive.names()).toEqual([1, 2, 3].map((number) => `chalet/chalet-${number}.jpg`));

    fireEvent.click(within(notice.parentElement as HTMLElement).getByText(t.undoRenameAction));
    await waitFor(async () => expect(await archive.names()).toEqual(cleaned));
    await waitFor(() => expect(screen.queryByText(done)).toBeNull());
  });

  it("says that there is nothing to clean only when the person asked", async () => {
    await openApp();
    fireEvent.click(screen.getByRole("button", { name: t.moreActionsTooltip }));
    fireEvent.click(screen.getByRole("menuitem", { name: `${t.trimSpacesAction}…` }));
    await screen.findByText(t.trimSpacesNoneFound);
    expect(screen.queryByRole("heading", { name: t.trimSpacesConfirmTitle })).toBeNull();
  });

  it("answers the keyboard shortcuts of Windows", async () => {
    await openApp();
    // Only what arrived after the folder was added gets a number.
    await archive.addFile("1978/new.jpg");
    press("r");
    await waitFor(async () => expect(await archive.names()).toEqual(["1978/1978-1.jpg", ...two]));

    press("z");
    await screen.findByText(t.undoRenameNotice);
    expect(await archive.names()).toContain("1978/new.jpg");
    press("z");
    await screen.findByText(t.undoNothingNotice);

    press("3");
    await waitFor(() =>
      expect(
        screen.getByRole("tab", { name: t.tabOrganization }).getAttribute("aria-selected"),
      ).toBe("true"),
    );

    press(",");
    await screen.findByRole("dialog", { name: t.settingsTitle });
  });

  it("shows why a command failed until the message is closed", async () => {
    await openApp();
    await archive.addFile("1978/new.jpg");
    await archive.call("setMasterFilesLocked", { locked: true });
    press("r");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain((await snapshot()).lastError);
    expect(alert.textContent).toContain("Master files lock is enabled");
    expect(await archive.names()).toContain("1978/new.jpg");
    fireEvent.click(within(alert).getByRole("button"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect((await snapshot()).lastError ?? null).toBeNull();
  });

  it("remembers the width of the sidebar and of the inspector", async () => {
    await openApp();
    const sidebar = screen.getByRole("separator", { name: t.toggleSidebarTooltip });
    const inspector = screen.getByRole("separator", { name: t.toggleInspectorTooltip });
    fireEvent.keyDown(sidebar, { key: "ArrowRight" });
    fireEvent.keyDown(inspector, { key: "ArrowLeft" });
    expect(window.localStorage.getItem("verso.sidebarWidth")).toBe("260");
    // At most a part of the window, here 1024 points wide.
    expect(window.localStorage.getItem("verso.inspectorWidth")).toBe("312");

    fireEvent.mouseDown(sidebar);
    fireEvent.mouseMove(window, { clientX: 200 });
    fireEvent.mouseUp(window);
    fireEvent.mouseMove(window, { clientX: 300 });
    expect(window.localStorage.getItem("verso.sidebarWidth")).toBe("200");
    fireEvent.doubleClick(inspector);
    expect(window.localStorage.getItem("verso.inspectorWidth")).toBe("300");
  });

  it("opens, renames and removes an album from the sidebar", async () => {
    await open([...two, "1981/z.jpg"]);
    await archive.call("createAlbum", { name: "Mamie", filePaths: await archive.pathsOf(two) });
    render(<App />);
    fireEvent.click(await screen.findByRole("option", { name: /Mamie/ }));
    await screen.findByRole("heading", { name: "Mamie" });
    // Only its own photos.
    await screen.findAllByAltText("a.jpg");
    expect(screen.queryAllByAltText("z.jpg")).toEqual([]);

    fireEvent.contextMenu(screen.getByRole("option", { name: /Mamie/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: t.albumRenameAction }));
    fireEvent.change(await screen.findByRole("textbox", { name: t.albumNameLabel }), {
      target: { value: "Rose" },
    });
    fireEvent.click(screen.getByRole("button", { name: t.renamePhotoConfirm }));
    await screen.findByRole("heading", { name: "Rose" });
    expect(await albumNames()).toEqual(["Rose"]);

    fireEvent.contextMenu(screen.getByRole("option", { name: /Rose/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: t.albumRemoveAction }));
    const confirm = await screen.findByRole("button", { name: t.albumRemoveConfirm });
    expect(await albumNames()).toEqual(["Rose"]);
    fireEvent.click(confirm);
    // The folder that was open before comes back.
    await screen.findByRole("heading", { level: 1, name: "Archive" });
    expect(await albumNames()).toEqual([]);
    expect(await archive.names()).toEqual([...two, "1981/z.jpg"]);
  });

  it("offers the actions of a folder and of a renamed photo with a right click", async () => {
    await open(two);
    const [filePath] = await archive.pathsOf(two);
    await archive.call("renamePhoto", { filePath, name: "Grand-maman" });
    render(<App />);
    const [row] = await screen.findAllByText("Archive");
    fireEvent.contextMenu(row);
    expect(await screen.findByRole("menuitem", { name: t.copyPathAction })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: t.pauseRuleAction }));
    await waitFor(async () => expect((await snapshot()).rules[0].isEnabled).toBe(false));

    fireEvent.contextMenu(screen.getByText("Grand-maman.jpg", { selector: ".activity-new" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: t.undoRenameAction }));
    await waitFor(async () => expect(await archive.names()).toEqual(two));
  });

  it("opens the dialogs of one subfolder for the Mac app", async () => {
    const series = ["Lake-1", "Lake-2", "Lake-3", "Boat-1", "Boat-2"];
    await openApp([...series.map((name) => `1978/${name}.jpg`), "1978/c.jpg", "1981/z.jpg"]);
    const subfolder = {
      action: "subfolderAction",
      ruleID: archive.ruleID,
      relativePath: "1978",
    } as const;
    await choose({ ...subfolder, value: "numberExisting" });
    await screen.findByRole("button", { name: `${t.numberExistingConfirmButton} (1)` });
    fireEvent.click(screen.getByRole("button", { name: t.cancelAction }));

    await choose({ ...subfolder, value: "organizeSeries" });
    expect(await screen.findAllByText(/Boat/)).not.toEqual([]);
  });

  it("follows the menus and the sidebar of the Mac app", async () => {
    await openApp([...two, "1981/z.jpg"]);
    const { ruleID } = archive;
    await choose({ action: "selectTab", value: "studio" });
    await screen.findAllByAltText("a.jpg");
    await choose({ action: "selectFolder", ruleID, relativePath: "1981", request: 7 });
    await screen.findAllByAltText("z.jpg");
    await waitFor(() => expect(screen.queryAllByAltText("a.jpg")).toEqual([]));

    await choose({ action: "folderAction", value: "remove", ruleID });
    const confirm = await screen.findByRole("button", { name: t.removeFolder });
    expect((await snapshot()).rules).toHaveLength(1);
    fireEvent.click(confirm);
    await waitFor(async () => expect((await snapshot()).rules).toEqual([]));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Archive" })).toBeNull());
  });
});
