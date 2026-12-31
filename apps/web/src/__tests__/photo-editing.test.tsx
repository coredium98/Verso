import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
  renderHook,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { versoBridge } from "../bridge/client";
import { PhotoLoupeModal } from "../components/PhotoLoupeModal";
import { VersoStudio } from "../components/VersoStudio";
import { usePhotoFiles } from "../hooks/usePhotoFiles";
import { clearAllMediaScopeCaches, followFiles } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import { albumSource } from "../utils/albums";
import type {
  AlbumDTO,
  AlbumSearchDTO,
  AppSnapshot,
  FolderRuleDTO,
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
} from "../types/domain";
import { openWithMenu } from "../utils/contextMenus";
import { forgetAllDrafts } from "../utils/draftStorage";

const t = getCatalog("fr");

const starred: AlbumSearchDTO = { text: "", tokens: [], filter: "favorites" };

afterEach(() => {
  cleanup();
  clearAllMediaScopeCaches();
  forgetAllDrafts();
  delete window.webkit;
});

function photo(name: string, extra: Partial<MediaMetadataDTO> = {}): MediaMetadataDTO {
  return {
    filePath: `/archive/1978/${name}`,
    filename: name,
    mediaKind: "photo",
    fileSizeBytes: 1000,
    relativeFolder: "1978",
    modifiedAtUnixMs: 1_700_000_000_000,
    isCloudEvicted: false,
    metadataLoaded: true,
    ...extra,
  };
}

const folder1978 = [{ relativePath: "1978" }, { relativePath: "Noël" }];

const rule: FolderRuleDTO = {
  id: "rule-1",
  folderPath: "/archive",
  folderName: "archive",
  isEnabled: true,
  targetMode: "subfolders",
  customPrefix: "",
  effectiveDirectPrefix: "archive",
  separator: "-",
  zeroPadDigits: 1,
  counterScope: "perPrefix",
  mediaFilter: "photosAndVideos",
  lowercaseExtension: false,
  includeNestedSubfolders: true,
  autoNormalizeSubfolders: true,
  createdAt: "2026-01-01T00:00:00Z",
  discoveredSubfolders: folder1978,
} as unknown as FolderRuleDTO;

type Request = { command: string; payload: Record<string, unknown> };

let changeCount = 0;
/** What the app answers after it changed files. */
const newState = (changed: object = rule) => ({
  lastError: null,
  rules: [changed],
  albums: [],
  recentActivity: [{ id: `change ${++changeCount}` }],
});

/** In-memory host that really stores the edits it receives. */
function startHost(
  photos: MediaMetadataDTO[],
  lockedPaths: string[] = [],
  answers: Record<string, unknown> = {},
) {
  const requests: Request[] = [];
  let stored = photos;
  const voices = new Set<string>();
  const answer = ({ command, payload }: Request): unknown => {
    const edit = (change: (item: MediaMetadataDTO) => MediaMetadataDTO) => {
      const paths = payload.filePaths as string[];
      const saved = paths.filter((path) => !lockedPaths.includes(path));
      stored = stored.map((item) => (saved.includes(item.filePath) ? change(item) : item));
      const failedCount = paths.length - saved.length;
      return {
        updatedCount: saved.length,
        failedCount,
        firstError: failedCount > 0 ? "technical detail" : null,
        firstErrorCode: failedCount > 0 ? "fileLocked" : null,
        canUndoMetadata: saved.length > 0,
        updatedItems: stored.filter((item) => saved.includes(item.filePath)),
      };
    };
    if (command in answers) return answers[command];
    switch (command) {
      case "listFolderMedia":
        return stored;
      case "applyMetadataBatch": {
        const patch = payload.patch as MediaMetadataPatchDTO;
        return edit((item) => ({
          ...item,
          caption: patch.caption ?? item.caption,
          captureDateRaw: patch.exifDateString ?? item.captureDateRaw,
          rating: patch.rating === undefined ? item.rating : patch.rating || null,
        }));
      }
      case "trashPhotos": {
        const removed = payload.filePaths as string[];
        stored = stored.filter((item) => !removed.includes(item.filePath));
        return newState();
      }
      case "sendToApplePhotos":
        return { addedCount: 1, updatedCount: 0, failedCount: 0 };
      case "createAlbum":
      case "addPhotosToAlbum":
      case "removePhotosFromAlbum":
      case "renamePhoto":
      case "movePhotos":
        return newState();
      case "createSubfolder": {
        const folders = [...folder1978, { relativePath: "Chalet" }];
        return newState({ ...rule, discoveredSubfolders: folders });
      }
      case "startVoiceDictation":
        return { started: true, keepsVoice: payload.filePath !== null };
      case "stopVoiceDictation":
        voices.add("/archive/1978/a.jpg");
        return { transcript: "Mamie au chalet", isVoiceKept: true };
      case "getPhotoVoice": {
        const path = voices.has(payload.filePath as string) ? "/archive/1978/a.m4a" : null;
        return { path, sound: path && payload.withSound ? "data:audio/mp4;base64,AAAA" : null };
      }
      case "removePhotoVoice":
        voices.delete(payload.filePath as string);
        return newState();
      case "findBirthYears":
        return { people: [], unknown: [], canAsk: false };
      case "findEventPlace":
        return null;
      case "estimatePhotoDate":
        return {
          filePath: payload.filePath,
          period: { earliestYear: 1976, latestYear: 1979, bestYear: 1978, eventDateISO: null },
          clues: [
            {
              kind: "people",
              names: ["Jeanne", "Paul"],
              firstYear: 1975,
              lastYear: 1980,
              photoCount: 12,
              agrees: true,
              proofs: [{ filePath: "/archive/1977/p.jpg", modifiedAtUnixMs: 1, year: 1977 }],
            },
            ...[["Chalet, Magog"], []].map((names, number) => ({
              kind: "place",
              names,
              firstYear: 1974,
              lastYear: 1979,
              photoCount: 5 + number,
              agrees: true,
              proofs: [],
            })),
          ],
          people: [{ name: "Jeanne", birthYear: null, deathYear: null }],
          signs: ["christmas", "snow", "snowNovemberToApril", "snowMayToOctober"],
        };
      case "setBirthYear":
        return newState();
      case "listPhotoApps":
        return [
          { id: "/System/Applications/Preview.app", name: "Preview", isDefault: true },
          { id: "/Applications/Photoshop.app", name: "Photoshop", isDefault: false },
          { id: "/Applications/Pixelmator.app", name: "Pixelmator", isDefault: false },
        ];
      case "openPhotosWith":
        return { ok: true };
      case "rotateMediaLossless":
        return edit((item) => item);
      case "analyzeFolderScans":
        return { insights: {}, duplicateGroups: [], dismissedKeys: [] };
      case "analyzeFolderPeople":
        throw new Error("the face model is not available");
      case "findVisuallySimilarPhotos":
        return { anchorFilePath: "", matches: [] };
      default:
        return [];
    }
  };
  window.webkit = {
    messageHandlers: {
      verso: {
        async postMessage(message: unknown) {
          const request = message as Request;
          requests.push(request);
          return { ok: true, data: answer(request) };
        },
      },
    },
  };
  return { requests, sent: (command: string) => requests.filter((r) => r.command === command) };
}

interface StudioOptions {
  albums?: AlbumDTO[];
  album?: AlbumDTO;
  /** Receives what the window tells the person. */
  notices?: string[];
}

function renderStudio(
  viewMode: "gallery" | "icons" = "gallery",
  { albums = [], album, notices = [] }: StudioOptions = {},
) {
  const errors: string[] = [];
  render(
    <VersoStudio
      rule={album ? albumSource(album) : rule}
      albums={albums}
      lives={{ birthYears: {}, deathYears: {} }}
      album={album}
      selectedSubfolderPath={album ? null : "1978"}
      onSelectSubfolderPath={() => {}}
      viewMode={viewMode}
      onChangeViewMode={() => {}}
      language="fr"
      t={t}
      onQuickLook={() => {}}
      runCommand={async (command, payload) => {
        const next = (await versoBridge.invoke(command, payload)) as AppSnapshot;
        followFiles(next);
        return next;
      }}
      onStatusNotice={(message) => notices.push(message)}
      onError={(message) => errors.push(message)}
    />,
  );
  return errors;
}

const valueOf = (field: HTMLElement) => (field as HTMLInputElement).value;

async function selectPhoto(name: string) {
  const image = (await screen.findAllByAltText(name))[0];
  fireEvent.click(image.closest("button") ?? image);
}

describe("Editing photos", () => {
  it("edits the photo reached with the gallery arrows", async () => {
    const host = startHost([photo("a.jpg"), photo("b.jpg")]);
    renderStudio();
    await selectPhoto("a.jpg");
    fireEvent.keyDown(window, { key: "ArrowRight" });

    const date = await screen.findByPlaceholderText(t.studioDateInputPlaceholder);
    fireEvent.change(date, { target: { value: "juillet 1978" } });
    fireEvent.keyDown(date, { key: "Enter", metaKey: true });

    await waitFor(() => expect(host.sent("applyMetadataBatch")).toHaveLength(1));
    expect(host.sent("applyMetadataBatch")[0].payload.filePaths).toEqual(["/archive/1978/b.jpg"]);
  });

  it("rotates only the photo shown in the loupe", async () => {
    const host = startHost([photo("a.jpg"), photo("b.jpg")]);
    renderStudio();
    await selectPhoto("a.jpg");
    fireEvent.keyDown(window, { key: "a", metaKey: true });
    fireEvent.keyDown(window, { code: "Space", key: " " });
    // The loupe is drawn after the studio, which has the same button for the whole selection.
    await screen.findByTestId("loupe-inspector-panel");
    fireEvent.click(screen.getAllByTitle(t.rotateRightTooltip).at(-1) as HTMLElement);

    await waitFor(() => expect(host.sent("rotateMediaLossless")).toHaveLength(1));
    expect(host.sent("rotateMediaLossless")[0].payload.filePaths).toEqual(["/archive/1978/a.jpg"]);
  });

  it("goes through every photo when saving removes them from the active filter", async () => {
    const names = ["a.jpg", "b.jpg", "c.jpg"];
    const host = startHost(names.map((name) => photo(name)));
    renderStudio();
    await selectPhoto("a.jpg");
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(`^${t.studioFilterMissingDate}\\s*\\(?\\d`) }),
    );
    fireEvent.keyDown(window, { code: "Space", key: " " });

    for (let index = 0; index < names.length; index += 1) {
      const date = await screen.findByTestId("loupe-date-input");
      fireEvent.change(date, { target: { value: "juillet 1978" } });
      await waitFor(() =>
        expect((screen.getByTestId("loupe-apply-btn") as HTMLButtonElement).disabled).toBe(false),
      );
      fireEvent.click(screen.getByTestId("loupe-apply-next-btn"));
      await waitFor(() => expect(host.sent("applyMetadataBatch")).toHaveLength(index + 1));
      if (index < names.length - 1) await waitFor(() => expect(valueOf(date)).toBe(""));
    }
    expect(host.sent("applyMetadataBatch").map((r) => r.payload.filePaths)).toEqual(
      names.map((name) => [`/archive/1978/${name}`]),
    );
  });

  it("says why a photo was not changed, in the language of the interface", async () => {
    startHost([photo("a.jpg")], ["/archive/1978/a.jpg"]);
    const errors = renderStudio();
    await selectPhoto("a.jpg");
    const date = await screen.findByPlaceholderText(t.studioDateInputPlaceholder);
    fireEvent.change(date, { target: { value: "1978" } });
    fireEvent.keyDown(date, { key: "Enter", metaKey: true });

    await waitFor(() => expect(errors.at(-1)).toContain(t.photoEditErrorFileLocked));
    expect(errors.at(-1)).not.toContain("technical detail");
  });

  it("asks once for scans and faces, even when the answer is empty or fails", async () => {
    const host = startHost([photo("a.jpg")]);
    renderStudio();
    await selectPhoto("a.jpg");
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(host.sent("analyzeFolderScans")).toHaveLength(1);
    expect(host.sent("analyzeFolderPeople").length).toBeLessThanOrEqual(1);
  });

  it("keeps the text being typed when the same photo is read again", () => {
    const show = (item: MediaMetadataDTO) => (
      <PhotoLoupeModal
        items={[item]}
        activeIndex={0}
        language="fr"
        t={t}
        onChangeIndex={() => {}}
        onRotatePhoto={() => {}}
        onOpenFaceTagModal={() => {}}
        onApplyMetadata={async () => true}
        onNativeQuickLook={() => {}}
        onClose={() => {}}
      />
    );
    const view = render(show(photo("a.jpg")));
    const story = screen.getByTestId("loupe-story-input");
    fireEvent.change(story, { target: { value: "Au chalet" } });
    view.rerender(show(photo("a.jpg", { people: ["Jeanne"], caption: "Autre" })));

    expect(valueOf(story)).toBe("Au chalet");
    expect(valueOf(screen.getByTestId("loupe-people-input"))).toBe("Jeanne");
    view.rerender(show(photo("b.jpg")));
    expect(valueOf(story)).toBe("");
    // The text waits with its photo, until it is discarded.
    view.rerender(show(photo("a.jpg", { caption: "Autre" })));
    expect(valueOf(story)).toBe("Au chalet");
    fireEvent.click(screen.getByText(t.discardChangesAction));
    expect(valueOf(story)).toBe("Autre");
  });
});

describe("photos as files", () => {
  const names = ["a.jpg", "b.jpg", "c.jpg"];
  // The panel on the right shows the chosen photo too.
  const findTile = (name: string) =>
    document.querySelector(`.studio-tile-thumb[alt="${name}"]`)?.closest("button");
  const tile = (name: string) => findTile(name) as HTMLElement;
  const press = (key: string, extra = {}) => fireEvent.keyDown(window, { key, ...extra });
  const selected = () => names.filter((name) => findTile(name)?.classList.contains("is-selected"));

  // The test browser draws nothing, so the grid needs a size to know what is visible.
  const sizes = ["clientWidth", "clientHeight"] as const;
  beforeEach(() => {
    for (const size of sizes) {
      Object.defineProperty(HTMLElement.prototype, size, { configurable: true, value: 600 });
    }
  });
  afterEach(() => {
    // The real ones belong to `Element`, and show again without these.
    for (const size of sizes) Reflect.deleteProperty(HTMLElement.prototype, size);
  });

  async function openGrid(photos = names.map((name) => photo(name))) {
    const host = startHost(photos);
    renderStudio("icons");
    await screen.findByAltText("a.jpg");
    return host;
  }

  it("keeps a text with the photo it was typed for, whatever is chosen next", async () => {
    const host = startHost([photo("a.jpg"), photo("b.jpg"), photo("c.jpg")]);
    renderStudio("icons");
    await screen.findByAltText("a.jpg");
    const click = (name: string, options = {}) => fireEvent.click(tile(name), options);
    const date = () => screen.getByPlaceholderText<HTMLInputElement>(t.studioDateInputPlaceholder);
    const save = () => fireEvent.keyDown(date(), { key: "Enter", metaKey: true });

    click("a.jpg");
    fireEvent.change(date(), { target: { value: "1978" } });
    click("b.jpg");
    expect(date().value).toBe("");
    expect(screen.getAllByRole("img", { name: t.unsavedTextLabel })).toHaveLength(1);
    save();
    expect(host.sent("applyMetadataBatch")).toEqual([]);

    // The window can close and open again.
    cleanup();
    renderStudio("icons");
    await screen.findByAltText("a.jpg");
    click("a.jpg");
    expect(date().value).toBe("1978");

    // One more photo keeps the text on the screen, then it waits for both.
    click("b.jpg", { metaKey: true });
    expect(date().value).toBe("1978");
    click("c.jpg");
    expect(date().value).toBe("");
    click("b.jpg");
    fireEvent.click(screen.getByText(t.unsavedGroupChooseAction));
    expect(date().value).toBe("1978");
    save();
    await waitFor(() => expect(screen.queryByTestId("unsaved-note")).toBeNull());
    const paths = ["/archive/1978/a.jpg", "/archive/1978/b.jpg"];
    expect(host.sent("applyMetadataBatch").map(({ payload }) => payload.filePaths)).toEqual([
      paths,
    ]);
  });

  it("says how many photos were not exported", async () => {
    const result = { exportedCount: 1, failedCount: 1, destinationDirectory: "/usb" };
    const host = startHost([photo("a.jpg"), photo("b.jpg")], [], {
      exportPhotosNormalized: { ...result, firstError: "b.jpg" },
    });
    const notices: string[] = [];
    const errors = renderStudio("icons", { notices });
    await screen.findByAltText("a.jpg");
    fireEvent.click(screen.getByText(new RegExp(`^${t.exportToolbarButton} \\(`)));
    fireEvent.click(await screen.findByText(new RegExp(`^${t.exportConfirmButton}`)));
    await waitFor(() => expect(host.sent("exportPhotosNormalized")).toHaveLength(1));
    await waitFor(() => expect(notices).toHaveLength(1));
    expect(notices[0]).toBe(fill(t.exportedPhotosNotice, { count: 1, folder: "/usb" }));
    expect(errors.at(-1)).toBe(fill(t.exportFailedNotice, { count: 1, reason: "b.jpg" }));
  });

  it("moves with the arrows and extends the selection with Shift", async () => {
    await openGrid();
    press("ArrowRight");
    expect(selected()).toEqual(["a.jpg"]);
    press("ArrowRight");
    expect(selected()).toEqual(["b.jpg"]);
    press("ArrowRight", { shiftKey: true });
    expect(selected()).toEqual(["b.jpg", "c.jpg"]);
    press("ArrowLeft", { shiftKey: true });
    press("ArrowLeft", { shiftKey: true });
    expect(selected()).toEqual(["a.jpg", "b.jpg"]);
    press("End");
    expect(selected()).toEqual(["c.jpg"]);
  });

  it("puts the selection in the trash, then selects the next photo", async () => {
    const host = await openGrid();
    fireEvent.click(tile("b.jpg"));
    press("Delete");
    await waitFor(() => expect(findTile("b.jpg")).toBeUndefined());
    expect(host.sent("trashPhotos")[0].payload).toEqual({ filePaths: ["/archive/1978/b.jpg"] });
    await waitFor(() => expect(selected()).toEqual(["c.jpg"]));
  });

  it("gives stars and favorites with the keyboard, then shows only the favorites", async () => {
    const host = await openGrid();
    fireEvent.click(tile("a.jpg"));
    press("3");
    await waitFor(() => expect(tile("a.jpg").querySelector(".rating-badge")).toBeTruthy());
    fireEvent.click(tile("b.jpg"));
    press(".");
    await waitFor(() => expect(tile("b.jpg").querySelector(".rating-badge")).toBeTruthy());
    const patches = host.sent("applyMetadataBatch").map(({ payload }) => payload.patch);
    expect(patches).toEqual([{ rating: 3 }, { rating: 5 }]);

    fireEvent.click(screen.getByText(t.studioFilterFavorites));
    expect(names.filter(findTile)).toEqual(["b.jpg"]);
    press(".");
    await waitFor(() => expect(findTile("b.jpg")).toBeUndefined());
    expect(host.sent("applyMetadataBatch")[2].payload.patch).toEqual({ rating: 0 });
  });

  it("proposes the years of an undated photo with their proofs, and writes nothing alone", async () => {
    const host = await openGrid();
    fireEvent.click(tile("a.jpg"));
    // The year of the folder is more exact than an estimate, until it is refused.
    const fromFolder = within(await screen.findByTestId("predicted-date-suggestion"));
    expect(screen.queryByTestId("date-estimate")).toBeNull();
    fireEvent.click(fromFolder.getByText(t.suggestionDismissAction));
    const card = within(await screen.findByTestId("date-estimate"));
    expect(card.getByText(fill(t.estimateBetween, { first: 1976, last: 1979 }))).toBeTruthy();
    expect(card.getByText(/Jeanne (et|and) Paul/).textContent).toContain("12");
    const years = fill(t.estimateBetween, { first: 1974, last: 1979 });
    card.getByText(fill(t.cluePlace, { names: "Chalet, Magog", count: 5, years }));
    card.getByText(fill(t.cluePosition, { count: 6, years }));
    expect(card.getByLabelText(fill(t.clueProofLabel, { year: 1977 }))).toBeTruthy();

    const birth = card.getByLabelText(fill(t.birthYearLabel, { name: "Jeanne" }));
    fireEvent.change(birth, { target: { value: "195" } });
    fireEvent.blur(birth);
    expect(host.sent("setBirthYear")).toEqual([]);
    fireEvent.change(birth, { target: { value: "1952" } });
    fireEvent.blur(birth);
    await waitFor(() => expect(host.sent("estimatePhotoDate").length).toBe(2));
    expect(host.sent("setBirthYear")[0].payload).toEqual({ name: "Jeanne", year: 1952 });
    const death = card.getByLabelText(fill(t.deathYearLabel, { name: "Jeanne" }));
    fireEvent.change(death, { target: { value: "2004" } });
    fireEvent.blur(death);
    await waitFor(() => expect(host.sent("setDeathYear").length).toBe(1));
    expect(host.sent("setDeathYear")[0].payload).toEqual({ name: "Jeanne", year: 2004 });
    const signs = [t.signChristmas, t.signSnow, t.signSnowNovemberToApril, t.signSnowMayToOctober];
    signs.forEach((sign) => expect(card.getByText(sign)).toBeTruthy());

    fireEvent.click(card.getByTestId("accept-date-estimate-btn"));
    expect(host.sent("applyMetadataBatch")).toEqual([]);
    const input = screen.getByPlaceholderText<HTMLInputElement>(t.studioDateInputPlaceholder);
    expect(input.value).toBe(fill(t.dateCircaLabel, { year: 1978 }));
  });

  it("opens the chosen photos in another app, like in the Finder", async () => {
    const host = await openGrid();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(tile("c.jpg"), { metaKey: true });
    fireEvent.contextMenu(tile("c.jpg"));
    // The apps are asked before the person reaches the submenu.
    const filePaths = ["/archive/1978/a.jpg", "/archive/1978/c.jpg"];
    await waitFor(() => expect(host.sent("listPhotoApps")[0]?.payload).toEqual({ filePaths }));
    const parent = screen.getByRole("menuitem", { name: t.openWithAction });
    expect(screen.queryByText("Pixelmator")).toBeNull();
    fireEvent.mouseEnter(parent);
    const submenu = await screen.findByRole("menu", { name: t.openWithAction });
    const names = within(submenu).getAllByRole("menuitem");
    expect(names.map((entry) => entry.textContent)).toEqual([
      fill(t.openWithDefault, { name: "Preview" }),
      "Photoshop",
      "Pixelmator",
      t.openWithOther,
    ]);
    fireEvent.click(within(submenu).getByText("Pixelmator"));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(host.sent("openPhotosWith").map((request) => request.payload)).toEqual([
      { filePaths, appID: "/Applications/Pixelmator.app" },
    ]);
  });

  it("reaches the other apps with the keyboard", async () => {
    const host = await openGrid();
    fireEvent.contextMenu(tile("a.jpg"));
    const parent = screen.getByRole("menuitem", { name: t.openWithAction });
    parent.focus();
    fireEvent.keyDown(parent, { key: "ArrowRight" });
    const submenu = await screen.findByRole("menu", { name: t.openWithAction });
    expect(document.activeElement?.textContent).toContain("Preview");
    // The arrows stay in the submenu and go around it.
    fireEvent.keyDown(document.activeElement ?? parent, { key: "ArrowUp" });
    expect(document.activeElement?.textContent).toBe(t.openWithOther);
    fireEvent.keyDown(submenu, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(parent);
    expect(screen.queryByText("Pixelmator")).toBeNull();
    fireEvent.keyDown(parent, { key: "ArrowRight" });
    fireEvent.click(await screen.findByText(t.openWithOther));
    expect(host.sent("openPhotosWith")[0].payload).toEqual({ filePaths: ["/archive/1978/a.jpg"] });
  });

  it("follows the habits of Explorer on Windows", () => {
    const apps = [
      { id: "photos", name: "Photos", isDefault: true },
      { id: "paint", name: "Paint", isDefault: false },
    ];
    const habits = { setsDefaultApart: false, canChooseAnother: true };
    const menu = openWithMenu(apps, getCatalog("fr", "windows"), habits, () => {});
    expect(menu.map((entry) => entry.label ?? "-")).toEqual([
      "Photos",
      "Paint",
      "-",
      "Choisir une autre application",
    ]);
  });

  it("tells when no app opens the photos together", () => {
    const habits = { setsDefaultApart: false, canChooseAnother: false };
    const [none] = openWithMenu([], t, habits, () => {});
    expect(none.label).toBe(t.openWithNoApp);
    expect(none.onSelect).toBeUndefined();
  });

  it("offers to undo only the action that was just done", async () => {
    const offers: (boolean | undefined)[] = [];
    const trash = async (record: object) => {
      const { result } = renderHook(() =>
        usePhotoFiles({
          rule,
          t,
          runCommand: async () => ({ lastError: null, recentActivity: [record] }) as never,
          onStatusNotice: (_, canUndo) => offers.push(canUndo),
        }),
      );
      await result.current.trash(["/archive/1978/b.jpg"]);
    };
    await trash({ kind: "trash", originalFilename: "b.jpg" });
    // The system did not say where the photo is: the latest record is an older action.
    await trash({ originalFilename: "b.jpg" });
    await trash({ kind: "trash", originalFilename: "a.jpg" });
    expect(offers).toEqual([true, false, false]);
  });

  it("renames the photo of the menu and keeps its extension", async () => {
    const host = await openGrid();
    fireEvent.contextMenu(tile("b.jpg"));
    fireEvent.click(screen.getByRole("menuitem", { name: t.renamePhotoAction }));
    const field = screen.getByLabelText(t.renamePhotoLabel);
    expect(valueOf(field)).toBe("b");
    fireEvent.change(field, { target: { value: "Grand-maman" } });
    fireEvent.click(screen.getByRole("button", { name: t.renamePhotoConfirm }));
    await waitFor(() =>
      expect(host.sent("renamePhoto")[0]?.payload).toEqual({
        filePath: "/archive/1978/b.jpg",
        name: "Grand-maman",
      }),
    );
  });

  it("moves several photos to a folder found without accents, or to a new one", async () => {
    const host = await openGrid();
    const openMove = (typed: string) => {
      fireEvent.contextMenu(tile("a.jpg"));
      fireEvent.click(screen.getByRole("menuitem", { name: t.movePhotosAction }));
      const field = screen.getByLabelText(t.movePhotosSearchPlaceholder);
      fireEvent.change(field, { target: { value: typed } });
    };
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(tile("c.jpg"), { metaKey: true });
    openMove("noel");
    fireEvent.click(screen.getByRole("button", { name: t.movePhotosConfirm }));
    const filePaths = ["/archive/1978/a.jpg", "/archive/1978/c.jpg"];
    await waitFor(() =>
      expect(host.sent("movePhotos")[0]?.payload).toEqual({
        ruleID: "rule-1",
        filePaths,
        relativePath: "Noël",
      }),
    );
    openMove("Chalet");
    fireEvent.click(screen.getByRole("button", { name: t.movePhotosCreateConfirm }));
    await waitFor(() =>
      expect(host.sent("movePhotos")[1]?.payload).toMatchObject({ relativePath: "Chalet" }),
    );
  });

  const family: AlbumDTO = {
    id: "album-1",
    name: "Mamie",
    photoCount: 2,
    search: null,
    filesKey: "1",
  };

  it("puts photos in an album found without accents, or in a new one", async () => {
    const host = startHost([photo("a.jpg"), photo("b.jpg")]);
    const smart = { ...family, id: "album-2", name: "Étoiles", search: starred };
    renderStudio("gallery", { albums: [{ ...family, name: "Été" }, smart] });
    await selectPhoto("a.jpg");
    fireEvent.keyDown(window, { key: "a", metaKey: true });

    const open = async () => {
      fireEvent.contextMenu(screen.getAllByAltText("a.jpg")[0]);
      fireEvent.click(await screen.findByRole("menuitem", { name: t.albumAddAction }));
      return screen.findByRole("textbox", { name: t.albumSearchPlaceholder });
    };
    const field = await open();
    // A smart album chooses its photos itself.
    expect(screen.getAllByRole("option").map((row) => row.textContent)).not.toContain("Étoiles");
    fireEvent.change(field, { target: { value: "ete" } });
    fireEvent.click(screen.getByRole("button", { name: t.albumAddConfirm }));
    const filePaths = ["/archive/1978/a.jpg", "/archive/1978/b.jpg"];
    await waitFor(() =>
      expect(host.sent("addPhotosToAlbum").map((r) => r.payload)).toEqual([
        { albumID: "album-1", filePaths },
      ]),
    );

    fireEvent.change(await open(), { target: { value: "Noël" } });
    fireEvent.click(screen.getByRole("button", { name: t.albumCreateConfirm }));
    await waitFor(() =>
      expect(host.sent("createAlbum").map((r) => r.payload)).toEqual([{ name: "Noël", filePaths }]),
    );
  });

  it("keeps the photos and the selection while the list is read again", async () => {
    const host = startHost([photo("a.jpg"), photo("b.jpg")]);
    renderStudio();
    await selectPhoto("a.jpg");
    const handler = window.webkit?.messageHandlers?.verso;
    const answerNow = handler?.postMessage.bind(handler);
    let finish = () => {};
    const slow = new Promise<void>((done) => (finish = done));
    window.webkit = {
      messageHandlers: {
        verso: { postMessage: (message) => slow.then(() => answerNow?.(message)) },
      },
    };
    act(() => followFiles(newState() as unknown as AppSnapshot));
    expect(screen.getAllByAltText("b.jpg").length).toBeGreaterThan(0);
    const listings = host.sent("listFolderMedia").length;
    await act(async () => finish());
    await waitFor(() => expect(host.sent("listFolderMedia").length).toBeGreaterThan(listings));
    fireEvent.keyDown(window, { key: "5" });
    await waitFor(() =>
      expect(host.sent("applyMetadataBatch")[0]?.payload.filePaths).toEqual([
        "/archive/1978/a.jpg",
      ]),
    );
  });

  it("takes photos out of an album with the Delete key, and never trashes them", async () => {
    const host = startHost([photo("a.jpg"), photo("b.jpg")]);
    renderStudio("gallery", { album: family });
    await selectPhoto("a.jpg");
    fireEvent.keyDown(window, { key: "Backspace" });
    await waitFor(() =>
      expect(host.sent("removePhotosFromAlbum").map((r) => r.payload)).toEqual([
        { albumID: "album-1", filePaths: ["/archive/1978/a.jpg"] },
      ]),
    );
    expect(host.sent("trashPhotos")).toEqual([]);
  });

  it("opens a smart album with its search, and saves a search as a smart album", async () => {
    const host = startHost([photo("a.jpg", { rating: 5 }), photo("b.jpg")]);
    renderStudio("gallery", { album: { ...family, photoCount: null, search: starred } });
    await screen.findAllByAltText("a.jpg");
    expect(screen.queryAllByAltText("b.jpg")).toEqual([]);
    expect(screen.queryByRole("button", { name: t.saveSearchAction })).toBeNull();
    cleanup();

    renderStudio();
    await screen.findAllByAltText("b.jpg");
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t.studioFilterFavorites) }));
    fireEvent.click(screen.getByRole("button", { name: t.saveSearchAction }));
    fireEvent.change(await screen.findByRole("textbox", { name: t.albumNameLabel }), {
      target: { value: "Favoris" },
    });
    fireEvent.click(screen.getByRole("button", { name: t.albumCreateConfirm }));
    await waitFor(() =>
      expect(host.sent("createAlbum").map((r) => r.payload)).toEqual([
        { name: "Favoris", search: starred },
      ]),
    );
  });

  it("keeps the voice beside the photo, plays it, and puts it in the trash", async () => {
    const host = startHost([photo("a.jpg"), photo("b.jpg")]);
    const notices: string[] = [];
    renderStudio("gallery", { notices });
    await selectPhoto("a.jpg");
    fireEvent.click(screen.getByRole("button", { name: t.voiceDictateButton }));
    const stop = await screen.findByRole("button", { name: t.voiceDictateStopButton });
    expect(host.sent("startVoiceDictation")[0].payload.filePath).toBe("/archive/1978/a.jpg");
    expect(screen.getByText(new RegExp(t.voiceWillBeKeptHint))).toBeTruthy();
    fireEvent.click(stop);

    fireEvent.click(await screen.findByRole("button", { name: t.voiceListenButton }));
    await screen.findByRole("slider", { name: t.voicePositionLabel });
    const sound = document.querySelector("audio")?.getAttribute("src");
    expect(sound).toBe("data:audio/mp4;base64,AAAA");
    expect(notices).toContain(t.voiceKeptWithStoryNotice);

    fireEvent.click(screen.getByRole("button", { name: t.voiceRemoveAction }));
    await waitFor(() => expect(notices).toContain(t.voiceRemovedNotice));
    expect(host.sent("removePhotoVoice")[0].payload).toEqual({ filePath: "/archive/1978/a.jpg" });
    expect(host.sent("trashPhotos")).toEqual([]);
  });

  it("sends the photos to Apple Photos, in the album of the same name", async () => {
    const host = startHost([photo("a.jpg")]);
    renderStudio("gallery", { album: family });
    await selectPhoto("a.jpg");
    fireEvent.contextMenu(screen.getAllByAltText("a.jpg")[0]);
    fireEvent.click(await screen.findByRole("menuitem", { name: t.applePhotosAction }));
    const field = await screen.findByRole("textbox", { name: t.applePhotosAlbumLabel });
    expect(valueOf(field)).toBe("Mamie");
    fireEvent.click(screen.getByRole("button", { name: t.applePhotosConfirm }));
    await waitFor(() =>
      expect(host.sent("sendToApplePhotos").map((r) => r.payload)).toEqual([
        { filePaths: ["/archive/1978/a.jpg"], album: "Mamie" },
      ]),
    );
  });

  it("sorts by date, with the photos without a date at the end", async () => {
    await openGrid([
      photo("a.jpg"),
      photo("b.jpg", { captureDateRaw: "1981:01:01 00:00:00" }),
      photo("c.jpg", { captureDateRaw: "1964:12:25 00:00:00" }),
    ]);
    const order = () =>
      Array.from(document.querySelectorAll(".studio-tile-name"), (name) => name.textContent);
    expect(order()).toEqual(names);
    fireEvent.change(screen.getByLabelText(t.photoSortLabel), { target: { value: "oldest" } });
    expect(order()).toEqual(["c.jpg", "b.jpg", "a.jpg"]);
    fireEvent.change(screen.getByLabelText(t.photoSortLabel), { target: { value: "newest" } });
    expect(order()).toEqual(["b.jpg", "c.jpg", "a.jpg"]);
    fireEvent.change(screen.getByLabelText(t.photoSortLabel), { target: { value: "name" } });
  });
});
