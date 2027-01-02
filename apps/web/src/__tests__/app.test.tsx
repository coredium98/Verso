import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { useAppSnapshot } from "../hooks/useAppSnapshot";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import { closeDrafts } from "../utils/draftStorage";
import { saveLayout } from "../utils/layoutStorage";
import { openArchive, type Archive } from "./archive";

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
  await closeDrafts();
  window.localStorage.clear();
  await archive?.close();
});

describe("the whole interface", () => {
  it("says that there is nothing to clean only when the person asked", async () => {
    await openApp();
    fireEvent.click(screen.getByRole("button", { name: t.moreActionsTooltip }));
    fireEvent.click(screen.getByRole("menuitem", { name: `${t.trimSpacesAction}…` }));
    await screen.findByText(t.trimSpacesNoneFound);
    expect(screen.queryByRole("heading", { name: t.trimSpacesConfirmTitle })).toBeNull();
  });

  it("undoes a cleanup from the message that counts it", async () => {
    await openApp(["1978/ a.jpg", "1978/b.jpg"]);
    fireEvent.click(screen.getByRole("button", { name: t.moreActionsTooltip }));
    fireEvent.click(screen.getByRole("menuitem", { name: `${t.trimSpacesAction}…` }));
    fireEvent.click(
      await screen.findByRole("button", { name: `${t.trimSpacesConfirmButton} (1)` }),
    );
    const notice = await screen.findByText("Cleaned 1 filename.");
    expect(await archive.names()).toEqual(two);
    fireEvent.click(within(notice.parentElement as HTMLElement).getByText(t.undoRenameAction));
    await waitFor(async () => expect(await archive.names()).toContain("1978/ a.jpg"));
    await waitFor(() => expect(screen.queryByText("Cleaned 1 filename.")).toBeNull());
  });

  it("answers the keyboard shortcuts of Windows", async () => {
    await openApp();
    // Nothing gets another name until the person asks. Then only what arrives gets a number.
    await archive.call("updateRule", { ruleID: archive.ruleID, isEnabled: true });
    await archive.addFile("1978/new.jpg");
    press("r");
    await waitFor(async () => expect(await archive.names()).toEqual(["1978/1978-1.jpg", ...two]));

    press("z");
    await screen.findByText(t.undoRenameNotice);
    expect(await archive.names()).toContain("1978/new.jpg");
    press("z");
    await screen.findByText(t.undoNothingNotice);
    press("y");
    await screen.findByText(t.redoRenameNotice);
    expect(await archive.names()).toContain("1978/1978-1.jpg");
    fireEvent.keyDown(window, { key: "Z", ctrlKey: true, shiftKey: true });
    await screen.findByText(t.redoNothingNotice);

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
    expect(alert.textContent).toContain("Your original files are protected");
    expect(await archive.names()).toContain("1978/new.jpg");
    fireEvent.click(within(alert).getByRole("button"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect((await snapshot()).lastError ?? null).toBeNull();
  });

  it("remembers the width of the sidebar and of the inspector", async () => {
    await openApp();
    const sidebar = screen.getByRole("separator", { name: t.toggleSidebarTooltip });
    // The overview has no inspector, as on a Mac.
    expect(screen.queryByRole("button", { name: t.toggleInspectorTooltip })).toBeNull();
    press("3");
    const inspector = await screen.findByRole("separator", { name: t.toggleInspectorTooltip });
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

  it("changes its color at once, and loses nothing that was typed", async () => {
    await openApp();
    press("2");
    fireEvent.click((await screen.findAllByAltText("a.jpg"))[0]);
    const date = () => screen.getByPlaceholderText<HTMLInputElement>(t.studioDateInputPlaceholder);
    await waitFor(date);
    date().focus();
    fireEvent.change(date(), { target: { value: "July 1978" } });
    press(",");
    fireEvent.click(await screen.findByRole("radio", { name: t.accentGreen }));
    await waitFor(() => expect(document.documentElement.dataset.accent).toBe("green"));
    const settings = screen.getByRole("dialog", { name: t.settingsTitle });
    fireEvent.click(within(settings).getByRole("button", { name: t.closeAction }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const [filePath] = await archive.pathsOf(["1978/a.jpg"]);
    await waitFor(async () =>
      expect((await archive.photo("1978/a.jpg")).captureDateRaw, filePath).toMatch(/^1978:07/),
    );
    expect((await snapshot()).preferences.accentColor).toBe("green");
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
    // The folder that was open before comes back.
    await screen.findByRole("heading", { level: 1, name: "Archive" });
    expect(await albumNames()).toEqual([]);
    expect(await archive.names()).toEqual([...two, "1981/z.jpg"]);
    // Nothing was asked: the message takes it back.
    await screen.findByText(fill(t.albumRemovedNotice, { name: "Rose" }));
    fireEvent.click(screen.getAllByRole("button", { name: t.undoRenameAction })[0]);
    await waitFor(async () => expect(await albumNames()).toEqual(["Rose"]));
  });

  it("keeps the window of a name open, with the text, when the name is taken", async () => {
    await openApp();
    press("2");
    fireEvent.contextMenu((await screen.findAllByAltText("a.jpg"))[0]);
    fireEvent.click(await screen.findByRole("menuitem", { name: t.renamePhotoAction }));
    const field = await screen.findByLabelText<HTMLInputElement>(t.renamePhotoLabel);
    fireEvent.change(field, { target: { value: "b" } });
    fireEvent.click(screen.getByRole("button", { name: t.renamePhotoConfirm }));
    const reason = await screen.findByRole("alert");
    expect(reason.textContent).toContain((await snapshot()).lastError);
    expect(screen.queryByLabelText(t.renamePhotoLabel)).toBe(field);
    expect(field.value).toBe("b");
    expect(await archive.names()).toEqual(two);

    // Another name then works.
    fireEvent.change(field, { target: { value: "c" } });
    fireEvent.click(screen.getByRole("button", { name: t.renamePhotoConfirm }));
    await waitFor(() => expect(screen.queryByLabelText(t.renamePhotoLabel)).toBeNull());
    expect(await archive.names()).toEqual(["1978/b.jpg", "1978/c.jpg"]);
  });

  it("stays in the open subfolder when it gets another name, and its old one back", async () => {
    await openApp(["lac/a.jpg", "1981/z.jpg"]);
    press("2");
    fireEvent.click(await screen.findByRole("option", { name: /^lac/ }));
    await waitFor(() => expect(screen.queryAllByAltText("z.jpg")).toEqual([]));
    fireEvent.click(screen.getByRole("button", { name: t.moreActionsTooltip }));
    fireEvent.click(screen.getByRole("menuitem", { name: `${t.capitalizeFoldersAction}…` }));
    fireEvent.click(
      await screen.findByRole("button", {
        name: new RegExp(`^${t.capitalizeFoldersConfirmButton}`),
      }),
    );
    const isOpen = (name: RegExp) =>
      waitFor(() =>
        expect(screen.getByRole("option", { name }).getAttribute("aria-selected")).toBe("true"),
      );
    await isOpen(/^Lac/);
    await screen.findAllByAltText("a.jpg");
    press("z");
    await isOpen(/^lac/);
  });

  it("opens a folder that was dropped on the window", async () => {
    await openApp();
    await archive.addFile("1990/new.jpg");
    await archive.host("addFolder", { path: `${archive.root}/1990`, targetMode: "subfolders" });
    await act(async () => void (await archive.lookAgain()));
    await screen.findByRole("heading", { level: 1, name: "1990" });
  });

  it("draws and asks nothing again when the app says what is already known", async () => {
    await open(two);
    const { result } = renderHook(useAppSnapshot);
    await waitFor(() => expect(result.current.snapshot).not.toBeNull());
    const { snapshot: known, lives } = result.current;
    await act(async () => void (await archive.lookAgain()));
    expect(result.current.snapshot).toBe(known);

    // Something else changed: the questions about the age of the people stay the same.
    await archive.call("setGlobalPause", { paused: true });
    await act(async () => void (await archive.lookAgain()));
    expect(result.current.snapshot?.isGloballyPaused).toBe(true);
    expect(result.current.lives).toBe(lives);
    await archive.call("setBirthYear", { name: "Rose", year: 1983 });
    await act(async () => void (await archive.lookAgain()));
    expect(result.current.lives?.birthYears).toEqual({ rose: 1983 });
  });

  it("offers the actions of a folder and of a renamed photo with a right click", async () => {
    await open(two);
    const [filePath] = await archive.pathsOf(two);
    await archive.call("renamePhoto", { filePath, name: "Grand-maman" });
    render(<App />);
    const [row] = await screen.findAllByText("Archive");
    fireEvent.contextMenu(row);
    expect(await screen.findByRole("menuitem", { name: t.copyPathAction })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: t.resumeRuleAction }));
    await waitFor(async () => expect((await snapshot()).rules[0].isEnabled).toBe(true));

    press("3");
    fireEvent.contextMenu(
      await screen.findByText("Grand-maman.jpg", { selector: ".activity-new" }),
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: t.undoRenameAction }));
    await waitFor(async () => expect(await archive.names()).toEqual(two));
  });

  it("opens the dialogs of one subfolder with a right click", async () => {
    const series = ["Lake-1", "Lake-2", "Lake-3", "Boat-1", "Boat-2"];
    await openApp([...series.map((name) => `1978/${name}.jpg`), "1978/c.jpg", "1981/z.jpg"]);
    press("3");
    const choose = async (action: string) => {
      fireEvent.contextMenu(await screen.findByText("1978", { selector: ".subfolder-relpath" }));
      fireEvent.click(await screen.findByRole("menuitem", { name: action }));
    };
    await choose(t.numberExistingAction);
    await screen.findByRole("button", { name: `${t.numberExistingConfirmButton} (1)` });
    fireEvent.click(screen.getByRole("button", { name: t.cancelAction }));

    await choose(t.seriesOrganizeAction);
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("opens a subfolder from the sidebar, and removes a folder", async () => {
    await openApp(["1970s/1978/a.jpg", "1981/z.jpg"]);
    press("2");
    await screen.findAllByAltText("a.jpg");
    fireEvent.click(screen.getByRole("option", { name: /1981/ }));
    await screen.findAllByAltText("z.jpg");
    await waitFor(() => expect(screen.queryAllByAltText("a.jpg")).toEqual([]));

    fireEvent.click(screen.getByRole("button", { name: t.moreActionsTooltip }));
    fireEvent.click(screen.getByRole("menuitem", { name: t.removeFolder }));
    await waitFor(async () => expect((await snapshot()).rules).toEqual([]));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Archive" })).toBeNull());
    await screen.findByText(fill(t.folderRemovedNotice, { name: "Archive" }));
    fireEvent.click(screen.getByRole("button", { name: t.undoRenameAction }));
    await waitFor(async () => expect((await snapshot()).rules).toHaveLength(1));
  });
});
