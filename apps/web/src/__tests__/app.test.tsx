import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { versoBridge } from "../bridge/client";
import { enCatalog as t } from "../i18n/en";
import type { AppSnapshot, RenameRecordDTO } from "../types/domain";

type Answers = Record<string, (payload: Record<string, unknown>) => unknown>;

let initial: AppSnapshot;
let calls: { command: string; payload: Record<string, unknown> }[];

/** The commands sent, without what the app asks by itself to draw the open folder. */
const sent = (command: string) =>
  calls.filter((call) => call.command === command).map((call) => call.payload);

/** Answers like the Windows app. An answer that throws is a refused command. */
function answerWith(answers: Answers) {
  const all: Answers = {
    getSnapshot: () => initial,
    getAIIndexProgress: () => ({
      isIndexing: false,
      isPaused: false,
      processedCount: 0,
      totalCount: 0,
    }),
    listFolderMedia: () => [],
    ...answers,
  };
  const invoke = async (_: string, args?: Record<string, unknown>) => {
    const { command, payload } = args as { command: string; payload: Record<string, unknown> };
    calls.push({ command, payload });
    if (command === "getBackupStatus") throw new Error("No backup in this test");
    return structuredClone(all[command]?.(payload) ?? { ok: true });
  };
  window.__TAURI_INTERNALS__ = { invoke };
  return invoke;
}

function record(id: string, batchID: string): RenameRecordDTO {
  return { ...initial.recentActivity[0], id, batchID };
}

async function openApp(answers: Answers = {}) {
  answerWith(answers);
  render(<App />);
  // The title of the open folder: the sidebar shows its name a little earlier.
  await screen.findByRole("heading", { level: 1, name: "Collections" });
}

beforeEach(async () => {
  calls = [];
  const preview = await versoBridge.invoke("getSnapshot", {});
  const preferences = { ...preview.preferences, checksForUpdates: false };
  initial = { ...preview, uiLanguage: "en", preferences };
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  delete window.__TAURI_INTERNALS__;
  delete window.webkit;
});

describe("the whole interface", () => {
  // A long path through four dialogs, slow on a busy computer.
  it("offers the cleanups of a new folder one after the other, then counts and undoes them", async () => {
    const added = { ...initial.rules[0], id: "new", folderName: "New" };
    const withFolder = { ...initial, rules: [...initial.rules, added] };
    const sample = { originalFilename: " a.jpg", cleanedFilename: "a.jpg" };
    await openApp({
      pickAndAddFolder: () => withFolder,
      previewWhitespaceCleanup: () => ({
        totalFiles: 2,
        affectedDirectories: 1,
        categories: [{ kind: "leading", fileCount: 2, sample }],
        samples: [sample],
      }),
      previewCapitalizeFolders: () => ({
        totalFolders: 1,
        totalFiles: 0,
        folderSamples: [{ original: "abc", capitalized: "Abc" }],
        fileSamples: [],
      }),
      previewNumberExisting: () => ({ totalFiles: 3, affectedDirectories: 1, samples: [] }),
      executeWhitespaceCleanup: () => ({
        ...withFolder,
        recentActivity: [record("1", "clean"), record("2", "clean"), ...initial.recentActivity],
      }),
      executeNumberExisting: () => ({
        ...withFolder,
        recentActivity: [record("3", "number"), record("1", "clean"), record("2", "clean")],
      }),
      undoLatestBatch: () => withFolder,
    });

    fireEvent.click(screen.getAllByRole("button", { name: new RegExp(t.addFolder) })[0]);
    await screen.findByRole("heading", { name: t.trimSpacesAutoOfferTitle });
    fireEvent.click(screen.getByRole("button", { name: `${t.trimSpacesConfirmButton} (2)` }));

    await screen.findByRole("heading", { name: t.capitalizeFoldersAutoTitle });
    expect(sent("executeWhitespaceCleanup")).toEqual([
      { ruleID: "new", relativeSubfolderPath: null, kinds: ["leading"] },
    ]);
    screen.getByText("Cleaned 2 filename(s).");
    fireEvent.click(screen.getByRole("button", { name: t.cancelAction }));

    await screen.findByRole("heading", { name: t.numberExistingAutoTitle });
    fireEvent.click(screen.getByRole("button", { name: `${t.numberExistingConfirmButton} (3)` }));
    const notice = await screen.findByText("Numbered 1 existing file(s).");
    expect(sent("executeCapitalizeFolders")).toEqual([]);

    fireEvent.click(within(notice.parentElement as HTMLElement).getByText(t.undoRenameAction));
    await waitFor(() => expect(sent("undoLatestBatch")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText("Numbered 1 existing file(s).")).toBeNull());
  }, 20_000);

  it("says that there is nothing to clean only when the person asked", async () => {
    const nothing = { totalFiles: 0, affectedDirectories: 0, samples: [] };
    await openApp({ previewWhitespaceCleanup: () => nothing });
    fireEvent.click(screen.getByRole("button", { name: t.moreActionsTooltip }));
    fireEvent.click(screen.getByRole("menuitem", { name: `${t.trimSpacesAction}…` }));
    await screen.findByText(t.trimSpacesNoneFound);
    expect(screen.queryByRole("heading", { name: t.trimSpacesConfirmTitle })).toBeNull();
  });

  it("answers the keyboard shortcuts of Windows", async () => {
    await openApp({
      scanRuleNow: () => initial,
      undoLatestAction: () => ({ kind: "none", snapshot: null }),
    });
    fireEvent.keyDown(window, { key: "r", ctrlKey: true });
    await waitFor(() => expect(sent("scanRuleNow")).toEqual([{ ruleID: "demo-rule-1" }]));

    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    await screen.findByText(t.undoNothingNotice);

    fireEvent.keyDown(window, { key: "3", ctrlKey: true });
    await waitFor(() =>
      expect(sent("updateWindow").at(-1)).toMatchObject({ activeTab: "organize" }),
    );

    fireEvent.keyDown(window, { key: ",", ctrlKey: true });
    await screen.findByRole("dialog", { name: t.settingsTitle });
  });

  it("shows why a command failed until the message is closed", async () => {
    await openApp({
      scanRuleNow: () => {
        throw new Error("The disk is full");
      },
    });
    fireEvent.keyDown(window, { key: "r", ctrlKey: true });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The disk is full");
    fireEvent.click(within(alert).getByRole("button"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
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
    const album = { id: "album-1", name: "Mamie", photoCount: 2, search: null, filesKey: "1" };
    await openApp({
      getSnapshot: () => ({ ...initial, albums: [album] }),
      renameAlbum: () => ({ ...initial, albums: [{ ...album, name: "Rose" }] }),
      removeAlbum: () => initial,
    });
    fireEvent.click(await screen.findByRole("option", { name: /Mamie/ }));
    await screen.findByRole("heading", { name: "Mamie" });
    await waitFor(() =>
      expect(sent("listFolderMedia").at(-1)).toMatchObject({ ruleID: "album-1" }),
    );

    fireEvent.contextMenu(screen.getByRole("option", { name: /Mamie/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: t.albumRenameAction }));
    fireEvent.change(await screen.findByRole("textbox", { name: t.albumNameLabel }), {
      target: { value: "Rose" },
    });
    fireEvent.click(screen.getByRole("button", { name: t.renamePhotoConfirm }));
    await screen.findByRole("heading", { name: "Rose" });
    expect(sent("renameAlbum")).toEqual([{ albumID: "album-1", name: "Rose" }]);

    fireEvent.contextMenu(screen.getByRole("option", { name: /Rose/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: t.albumRemoveAction }));
    expect(sent("removeAlbum")).toEqual([]);
    fireEvent.click(await screen.findByRole("button", { name: t.albumRemoveConfirm }));
    // The folder that was open before comes back.
    await screen.findByRole("heading", { name: initial.rules[0].folderName });
    expect(sent("removeAlbum")).toEqual([{ albumID: "album-1" }]);
  });

  it("offers the actions of a folder, a subfolder and a renamed photo with a right click", async () => {
    await openApp({ undoRename: () => ({ ...initial, recentActivity: [] }) });
    const rows = screen.getAllByText("Collections");
    fireEvent.contextMenu(rows[0]);
    fireEvent.click(await screen.findByRole("menuitem", { name: t.copyPathAction }));
    await screen.findByText(t.pathCopiedNotice);
    expect(sent("copyToClipboard")).toEqual([{ text: "/Volumes/Archive/Collections" }]);

    fireEvent.contextMenu(screen.getByText("CDE-2.tif"));
    fireEvent.click(await screen.findByRole("menuitem", { name: t.undoRenameAction }));
    await waitFor(() => expect(sent("undoRename")).toEqual([{ recordID: "act-1" }]));
  });

  it("follows the menus and the sidebar of the Mac app", async () => {
    const invoke = answerWith({ removeRule: () => ({ ...initial, rules: [] }) });
    delete window.__TAURI_INTERNALS__;
    const postMessage = async (message: unknown) => ({
      ok: true,
      data: await invoke("verso_ipc", message as Record<string, unknown>),
    });
    window.webkit = { messageHandlers: { verso: { postMessage } } };
    render(<App />);
    await waitFor(() => expect(sent("updateWindow").some((p) => "folders" in p)).toBe(true));

    const choose = (event: Parameters<NonNullable<typeof window.__VERSO_MENU_ACTION__>>[0]) =>
      act(async () => window.__VERSO_MENU_ACTION__?.(event));
    const ruleID = "demo-rule-1";
    await choose({ action: "selectFolder", ruleID, relativePath: "ABC", request: 7 });
    expect(sent("updateWindow").at(-1)).toMatchObject({
      selectedFolderID: "demo-rule-1/ABC",
      selectionRequest: 7,
    });
    await choose({ action: "folderAction", value: "remove", ruleID });
    fireEvent.click(await screen.findByRole("button", { name: t.removeFolder }));
    await waitFor(() => expect(sent("removeRule")).toEqual([{ ruleID }]));

    // The menus own the shortcuts.
    fireEvent.keyDown(window, { key: "r", metaKey: true });
    expect(sent("scanRuleNow")).toEqual([]);
  });
});
