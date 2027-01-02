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
import { versoBridge } from "../bridge/client";
import { ContextMenu } from "../components/ContextMenu";
import { PhotoLoupeModal } from "../components/PhotoLoupeModal";
import { describeSelection } from "../components/studio/currentDetails";
import { VersoStudio } from "../components/VersoStudio";
import { clearAllMediaScopeCaches, followFiles } from "../hooks/useFolderMediaStore";
import { useDateEstimate } from "../hooks/useDateEstimate";
import { usePhotoDraft } from "../hooks/usePhotoDraft";
import { usePhotoFiles, type RunCommand } from "../hooks/usePhotoFiles";
import { useStoredPhotoDraft } from "../hooks/useStoredPhotoDraft";
import { useToldStory } from "../hooks/useToldStory";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { AlbumDTO, AppSnapshot, Lives, MediaMetadataDTO } from "../types/domain";
import { albumSource } from "../utils/albums";
import { openWithMenu } from "../utils/contextMenus";
import { closeDrafts } from "../utils/draftStorage";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");
const three = ["1978/a.jpg", "1978/b.jpg", "1978/c.jpg"];

const NOTHING_REFUSED = new Set<string>();

let archive: Archive;

/** Real photos in a real folder. New files keep their names. */
async function open(files: string[]) {
  archive = await openArchive(files);
  await archive.call("setGlobalPause", { paused: true });
  return archive;
}

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  await closeDrafts();
  await archive?.close();
});

const runCommand: RunCommand = async (command, payload) => {
  const next = (await versoBridge.invoke(command, payload)) as AppSnapshot;
  followFiles(next);
  return next;
};

interface StudioOptions {
  album?: AlbumDTO;
  /** Receives what the window tells the person. */
  notices?: string[];
}

async function renderStudio(
  viewMode: "gallery" | "icons" = "gallery",
  { album, notices = [] }: StudioOptions = {},
) {
  const errors: string[] = [];
  const { rules, albums } = await archive.call("getSnapshot", {});
  render(
    <VersoStudio
      rule={album ? albumSource(album) : rules[0]}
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
      runCommand={runCommand}
      onStatusNotice={(message) => notices.push(message)}
      onError={(message) => errors.push(message)}
    />,
  );
  await screen.findAllByAltText("a.jpg");
  return errors;
}

const valueOf = (field: HTMLElement) => (field as HTMLInputElement).value;
const dateField = () =>
  screen.findByPlaceholderText<HTMLInputElement>(t.studioDateInputPlaceholder);

async function selectPhoto(name: string) {
  const image = (await screen.findAllByAltText(name))[0];
  fireEvent.click(image.closest("button") ?? image);
}

/** Waits until the photo is so on the disk. */
const onDisk = (file: string, expected: Partial<MediaMetadataDTO>) =>
  waitFor(async () => expect(await archive.photo(file)).toMatchObject(expected));

/** Pictures of the tests are made without any detail, so these are still untouched. */
const untouched = async (file: string) => {
  const { captureDateRaw, rating } = await archive.photo(file);
  expect([captureDateRaw ?? null, rating ?? null]).toEqual([null, null]);
};

describe("Editing photos", () => {
  it("edits the photo reached with the gallery arrows", async () => {
    await open(["1978/a.jpg", "1978/b.jpg"]);
    await renderStudio();
    await selectPhoto("a.jpg");
    fireEvent.keyDown(window, { key: "ArrowRight" });

    const date = await dateField();
    fireEvent.change(date, { target: { value: "juillet 1978" } });
    fireEvent.keyDown(date, { key: "Enter", ctrlKey: true });
    await waitFor(async () =>
      expect((await archive.photo("1978/b.jpg")).captureDateRaw).toMatch(/^1978:07/),
    );
    await untouched("1978/a.jpg");
  });

  it("rotates only the photo shown in the loupe", async () => {
    await open(["1978/a.jpg", "1978/b.jpg"]);
    const before = await archive.photo("1978/b.jpg");
    const { modifiedAtUnixMs } = await archive.photo("1978/a.jpg");
    await renderStudio();
    await selectPhoto("a.jpg");
    fireEvent.keyDown(window, { key: "a", ctrlKey: true });
    fireEvent.keyDown(window, { code: "Space", key: " " });
    // The loupe is drawn after the studio, which has the same button for the whole selection.
    // The Alt key turns the other way.
    await screen.findByTestId("loupe-inspector-panel");
    fireEvent.click(screen.getAllByTitle(t.rotateHint).at(-1) as HTMLElement, { altKey: true });

    await waitFor(async () =>
      expect((await archive.photo("1978/a.jpg")).modifiedAtUnixMs).not.toBe(modifiedAtUnixMs),
    );
    expect(await archive.photo("1978/b.jpg")).toEqual(before);
  });

  it("comes back to the large photo after a dialog, from its bar or its menu", async () => {
    await open(["1978/a.jpg", "1978/b.jpg"]);
    await renderStudio();
    await selectPhoto("a.jpg");
    fireEvent.keyDown(window, { code: "Space", key: " " });
    const large = () => screen.queryByRole("dialog", { name: "a.jpg" });
    const bar = await screen.findByRole("dialog", { name: "a.jpg" });

    fireEvent.click(within(bar).getByTitle(t.cropAction));
    const dialog = await screen.findByRole("dialog", { name: t.cropTitle });
    expect(large()).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: t.cancelAction }));
    await waitFor(() => expect(large()).not.toBeNull());

    fireEvent.contextMenu(within(large() as HTMLElement).getByAltText("a.jpg"));
    // The photo is already open.
    expect(screen.queryByRole("menuitem", { name: t.loupeOpenButton })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: t.renamePhotoAction }));
    fireEvent.click(await screen.findByRole("button", { name: t.cancelAction }));
    await waitFor(() => expect(large()).not.toBeNull());
  });

  it("goes through every photo when saving removes them from the active filter", async () => {
    await open(three);
    await renderStudio();
    await selectPhoto("a.jpg");
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(`^${t.studioFilterMissingDate}\\s*\\(?\\d`) }),
    );
    fireEvent.keyDown(window, { code: "Space", key: " " });

    for (const file of three) {
      const date = await screen.findByTestId("loupe-date-input");
      date.focus();
      fireEvent.change(date, { target: { value: "juillet 1978" } });
      await screen.findAllByText("✓ Juillet 1978");
      if (file !== three.at(-1)) fireEvent.click(screen.getByTestId("loupe-next-btn"));
      else date.blur();
      await waitFor(async () =>
        expect((await archive.photo(file)).captureDateRaw).toMatch(/^1978:07/),
      );
      if (file !== three.at(-1)) await waitFor(() => expect(valueOf(date)).toBe(""));
    }
  });

  it("says why a photo was not changed, in the language of the interface", async () => {
    await open(["1978/a.jpg"]);
    await archive.protectFile("1978/a.jpg");
    const errors = await renderStudio();
    await selectPhoto("a.jpg");
    const date = await dateField();
    fireEvent.change(date, { target: { value: "1978" } });
    fireEvent.keyDown(date, { key: "Enter", ctrlKey: true });

    await waitFor(() => expect(errors.at(-1)).toContain(t.photoEditErrorFileLocked));
    expect(errors.at(-1)).not.toContain("read-only");
    await untouched("1978/a.jpg");
  });

  it("keeps the window of the faces open, with the names, when they cannot be saved", async () => {
    await open(["1978/a.jpg"]);
    const face = { x: 0.5, y: 0.5, width: 0.3, height: 0.3, source: "manual" };
    await archive.write("1978/a.jpg", { faceRegions: [{ ...face, id: "one", name: "Rose" }] });
    await archive.protectFile("1978/a.jpg");
    const errors = await renderStudio();
    await selectPhoto("a.jpg");
    fireEvent.keyDown(window, { code: "Space", key: " " });
    const large = await screen.findByRole("dialog", { name: "a.jpg" });
    fireEvent.click(within(large).getByTitle(t.studioTagFacesButton));
    const dialog = within(await screen.findByRole("dialog", { name: t.faceModalTitle }));
    const name = dialog.getByPlaceholderText(t.faceModalNamePlaceholder);
    fireEvent.change(name, { target: { value: "Jeanne" } });
    fireEvent.click(dialog.getByText(t.faceModalSaveButton));

    await waitFor(() => expect(errors.at(-1)).toContain(t.photoEditErrorFileLocked));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByRole("dialog", { name: t.faceModalTitle })).not.toBeNull();
    expect(valueOf(name)).toBe("Jeanne");
  });

  it("follows the large photo to its new name", async () => {
    await open(three);
    await renderStudio();
    await selectPhoto("a.jpg");
    fireEvent.keyDown(window, { code: "Space", key: " " });
    const large = await screen.findByRole("dialog", { name: "a.jpg" });
    fireEvent.contextMenu(within(large).getByAltText("a.jpg"));
    fireEvent.click(screen.getByRole("menuitem", { name: t.renamePhotoAction }));
    const field = await screen.findByLabelText(t.renamePhotoLabel);
    fireEvent.change(field, { target: { value: "Chalet" } });
    fireEvent.click(screen.getByRole("button", { name: t.renamePhotoConfirm }));
    await screen.findByRole("dialog", { name: "Chalet.jpg" });

    // What is typed is saved in the renamed photo, and the keys still work.
    const date = screen.getByTestId("loupe-date-input");
    date.focus();
    fireEvent.change(date, { target: { value: "juillet 1978" } });
    await screen.findAllByText("✓ Juillet 1978");
    date.blur();
    await onDisk("1978/Chalet.jpg", { captureDateRaw: "1978:07:01 12:00:00" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    await screen.findByRole("dialog", { name: "b.jpg" });
  });

  it("adds the names typed beside a photo, and replaces them in the large view", async () => {
    await open(["1978/a.jpg"]);
    await archive.write("1978/a.jpg", { people: ["Rose"] });
    const [path] = await archive.pathsOf(["1978/a.jpg"]);
    const items = [await archive.photo("1978/a.jpg")];
    const panel = renderHook(() => usePhotoDraft("fr", [path], items)).result;
    const large = renderHook(() => useStoredPhotoDraft(items[0], "fr")).result;

    act(() => panel.current.setPeople("Paul"));
    expect(panel.current.patch).toEqual({ addedPeople: ["Paul"] });
    expect(large.current.fields.people).toBe("Rose, Paul");
    act(() => large.current.setField("people", "Paul"));
    expect(large.current.patch).toEqual({ people: ["Paul"] });
    expect(panel.current.patch).toEqual({ people: ["Paul"] });
  });

  it("estimates the date again when a year of birth is given elsewhere", async () => {
    await open(["1978/a.jpg"]);
    const photo = await archive.photo("1978/a.jpg");
    const count = () => archive.asked.filter((asked) => asked === "estimatePhotoDate").length;
    const { rerender } = renderHook(
      ({ lives }) => useDateEstimate(photo, NOTHING_REFUSED, lives, runCommand),
      { initialProps: { lives: { birthYears: {}, deathYears: {} } as Lives } },
    );
    await waitFor(() => expect(count()).toBe(1));
    rerender({ lives: { birthYears: { rose: 1983 }, deathYears: {} } });
    await waitFor(() => expect(count()).toBe(2));
    // The same years in another answer of the engine change nothing.
    rerender({ lives: { birthYears: { rose: 1983 }, deathYears: {} } });
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(count()).toBe(2);
  });

  it("asks once for the faces and the suggestions, even when nothing was found", async () => {
    await open(["1978/a.jpg"]);
    // Its details are already known: those that arrive later are a good reason to ask again.
    await archive.photo("1978/a.jpg");
    await renderStudio();
    await selectPhoto("a.jpg");
    const count = (command: string) => archive.asked.filter((asked) => asked === command).length;
    await waitFor(() => expect(count("suggestPhotoDetails")).toBe(1), { timeout: 5_000 });
    // Long enough for a second question, if there was one.
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(count("suggestPhotoDetails")).toBe(1);
    expect(count("analyzeFolderPeople")).toBeLessThanOrEqual(1);
  });

  it("keeps the text being typed when the same photo is read again", async () => {
    await open(["1978/a.jpg", "1978/b.jpg"]);
    const [a, b] = await Promise.all(["1978/a.jpg", "1978/b.jpg"].map(archive.photo));
    const show = (item: MediaMetadataDTO) => (
      <PhotoLoupeModal
        items={[item]}
        activeIndex={0}
        language="fr"
        t={t}
        onChangeIndex={() => {}}
        onRotatePhoto={() => {}}
        onTagFaces={() => {}}
        onCrop={() => {}}
        onRestore={() => {}}
        onContextMenu={() => {}}
        // The photo refuses the text, which then stays with it.
        onApplyMetadata={async () => false}
        onPlayVideo={() => {}}
        onClose={() => {}}
      />
    );
    const view = render(show(a));
    const story = screen.getByTestId("loupe-story-input");
    fireEvent.change(story, { target: { value: "Au chalet" } });
    view.rerender(show({ ...a, people: ["Jeanne"], caption: "Autre" }));

    expect(valueOf(story)).toBe("Au chalet");
    expect(valueOf(screen.getByTestId("loupe-people-input"))).toBe("Jeanne");
    view.rerender(show(b));
    expect(valueOf(story)).toBe("");
    // The text waits with its photo, until it is discarded.
    view.rerender(show({ ...a, caption: "Autre" }));
    expect(valueOf(story)).toBe("Au chalet");
    fireEvent.click(await screen.findByText(t.discardAction));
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

  async function openGrid(files = three) {
    await open(files);
    return renderStudio("icons");
  }

  it("keeps a text with the photo it was typed for, whatever is chosen next", async () => {
    await openGrid();
    const click = (name: string, options = {}) => fireEvent.click(tile(name), options);
    const date = () => screen.getByPlaceholderText<HTMLInputElement>(t.studioDateInputPlaceholder);

    // Several photos wait for the button, which says how many they are.
    click("a.jpg");
    click("b.jpg", { ctrlKey: true });
    fireEvent.change(date(), { target: { value: "1978" } });
    expect(screen.getByText(fill(t.applyDate, { count: 2 }))).toBeTruthy();
    click("c.jpg");
    expect(date().value).toBe("");
    expect(screen.getAllByRole("img", { name: t.unsavedTextLabel })).toHaveLength(2);

    // The window can close and open again.
    cleanup();
    await renderStudio("icons");
    expect(archive.asked).not.toContain("applyMetadataBatch");
    click("b.jpg");
    fireEvent.click(screen.getByText(t.unsavedGroupChooseAction));
    expect(date().value).toBe("1978");
    await screen.findByText("✓ 1978");
    fireEvent.click(screen.getByTestId("studio-apply-btn"));
    await waitFor(() => expect(screen.queryByTestId("unsaved-note")).toBeNull());
    for (const file of ["1978/a.jpg", "1978/b.jpg"]) {
      expect((await archive.photo(file)).captureDateRaw).toMatch(/^1978/);
    }
    await untouched("1978/c.jpg");
  });

  it("saves one photo when the person leaves the field, and keeps what Verso cannot read", async () => {
    const errors = await openGrid();
    fireEvent.click(tile("a.jpg"));
    const caption = screen.getByPlaceholderText<HTMLTextAreaElement>(t.studioCaptionPlaceholder);
    caption.focus();
    fireEvent.change(caption, { target: { value: "Au chalet" } });
    expect(archive.asked).not.toContain("applyMetadataBatch");
    caption.blur();
    await onDisk("1978/a.jpg", { caption: "Au chalet" });
    await waitFor(() => expect(caption.value).toBe(""));

    fireEvent.click(tile("b.jpg"));
    const date = screen.getByPlaceholderText<HTMLInputElement>(t.studioDateInputPlaceholder);
    date.focus();
    fireEvent.change(date, { target: { value: "la tempête" } });
    await screen.findByText(t.studioDateInvalidHint);
    date.blur();
    expect(screen.getByTestId("unsaved-note")).toBeTruthy();
    expect(date.value).toBe("la tempête");
    await untouched("1978/b.jpg");
    expect(errors).toEqual([]);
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
    await openGrid();
    fireEvent.click(tile("b.jpg"));
    press("Delete");
    await waitFor(() => expect(findTile("b.jpg")).toBeUndefined());
    await waitFor(() => expect(selected()).toEqual(["c.jpg"]));
    expect(await archive.names()).toEqual(["1978/a.jpg", "1978/c.jpg"]);
    // It comes back from the trash of the system.
    await archive.call("undoLatestAction", {});
    expect(await archive.names()).toEqual(three);
  });

  it("gives stars and favorites with the keyboard, then shows only the favorites", async () => {
    await openGrid();
    fireEvent.click(tile("a.jpg"));
    press("3");
    await onDisk("1978/a.jpg", { rating: 3 });
    await waitFor(() => expect(tile("a.jpg").querySelector(".rating-badge")).toBeTruthy());
    fireEvent.click(tile("b.jpg"));
    press(".");
    await onDisk("1978/b.jpg", { rating: 5 });

    fireEvent.click(screen.getByText(t.studioFilterFavorites));
    await waitFor(() => expect(names.filter(findTile)).toEqual(["b.jpg"]));
    // The same key takes the star back once the screen shows it, not before.
    await waitFor(() => expect(tile("b.jpg").querySelector(".rating-badge")).toBeTruthy());
    press(".");
    await waitFor(() => expect(findTile("b.jpg")).toBeUndefined());
    await untouched("1978/b.jpg");

    // The stars from before come back.
    fireEvent.click(screen.getByText(t.studioFilterAll));
    await waitFor(() => expect(findTile("a.jpg")).toBeTruthy());
    fireEvent.click(tile("a.jpg"));
    press(".");
    await onDisk("1978/a.jpg", { rating: 5 });
    await waitFor(() => expect(tile("a.jpg").querySelector(".rating-badge")?.textContent).toBe(""));
    press(".");
    await onDisk("1978/a.jpg", { rating: 3 });
  });

  it("proposes the years of an undated photo with their proofs, and writes nothing alone", async () => {
    // The same two people together, almost in the same years.
    const known = [1977, 1977, 1978, 1978, 1978, 1978].map((year, index) => ({
      file: `Chalet/known-${index}.jpg`,
      patch: { exifDateString: `${year}:0${index + 1}:09 14:00:00`, people: ["Jeanne", "Paul"] },
    }));
    await open(["1978/a.jpg", ...known.map(({ file }) => file)]);
    await archive.write("1978/a.jpg", { people: ["Jeanne", "Paul"] });
    for (const { file, patch } of known) await archive.write(file, patch);
    await renderStudio("icons");
    fireEvent.click(tile("a.jpg"));
    // The year of the folder is more exact than an estimate, until it is refused.
    const fromFolder = within(await screen.findByTestId("predicted-date-suggestion"));
    expect(screen.queryByTestId("date-estimate")).toBeNull();
    fireEvent.click(fromFolder.getByText(t.suggestionDismissAction));
    const card = within(await screen.findByTestId("date-estimate"));
    expect(card.getAllByText(/Jeanne/).length).toBeGreaterThan(0);
    // The proofs are photos of the folder that already have their date.
    expect(card.getAllByLabelText(fill(t.clueProofLabel, { year: 1978 })).length).toBeGreaterThan(
      0,
    );

    const birth = card.getByLabelText(fill(t.birthYearLabel, { name: "Jeanne" }));
    fireEvent.change(birth, { target: { value: "195" } });
    fireEvent.blur(birth);
    expect(archive.asked).not.toContain("setBirthYear");
    fireEvent.change(birth, { target: { value: "1952" } });
    fireEvent.blur(birth);
    await waitFor(async () =>
      expect((await archive.call("getSnapshot", {})).birthYears).toEqual({ jeanne: 1952 }),
    );
    const death = card.getByLabelText(fill(t.deathYearLabel, { name: "Jeanne" }));
    fireEvent.change(death, { target: { value: "2004" } });
    fireEvent.blur(death);
    await waitFor(async () =>
      expect((await archive.call("getSnapshot", {})).deathYears).toEqual({ jeanne: 2004 }),
    );

    fireEvent.click(await card.findByTestId("accept-date-estimate-btn"));
    expect((await dateField()).value).toMatch(/197\d/);
    await untouched("1978/a.jpg");
  });

  const apps = [
    { id: "preview", name: "Preview", isDefault: true, isForPhotos: false },
    { id: "pixelmator", name: "Pixelmator", isDefault: false, isForPhotos: true },
  ];

  /** The menu that opens the photos in these apps. The apps themselves depend on the computer. */
  function showOpenWith() {
    const chosen: (string | undefined)[] = [];
    const loadSubmenu = async () => openWithMenu(apps, t, true, (id) => chosen.push(id));
    const items = [{ id: "openWith", label: t.openWithAction, loadSubmenu }];
    render(<ContextMenu x={0} y={0} items={items} onClose={() => {}} />);
    return { chosen, parent: screen.getByRole("menuitem", { name: t.openWithAction }) };
  }

  it("lists the apps, the usual one first", async () => {
    const { chosen, parent } = showOpenWith();
    expect(screen.queryByText("Pixelmator")).toBeNull();
    fireEvent.mouseEnter(parent);
    const submenu = await screen.findByRole("menu", { name: t.openWithAction });
    const entries = within(submenu).getAllByRole("menuitem");
    expect(entries.map((entry) => entry.textContent)).toEqual([
      "Preview",
      "Pixelmator",
      t.openWithOther,
    ]);
    fireEvent.click(within(submenu).getByText("Pixelmator"));
    expect(chosen).toEqual(["pixelmator"]);
  });

  it("reaches the other apps with the keyboard", async () => {
    const { chosen, parent } = showOpenWith();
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
    expect(chosen).toEqual([undefined]);
  });

  it("tells when no app opens the photos together", () => {
    const [none] = openWithMenu([], t, false, () => {});
    expect(none.label).toBe(t.openWithNoApp);
    expect(none.onSelect).toBeUndefined();
  });

  it("offers to undo a photo that was just put in the trash", async () => {
    await open(three);
    const { rules } = await archive.call("getSnapshot", {});
    const offers: (boolean | undefined)[] = [];
    const { result } = renderHook(() =>
      usePhotoFiles({
        rule: rules[0],
        t,
        runCommand,
        onStatusNotice: (_, canUndo) => offers.push(canUndo),
      }),
    );
    const paths = await archive.pathsOf(["1978/b.jpg"]);
    await act(async () => void (await result.current.trash(paths)));
    expect(offers).toEqual([true]);
    await archive.call("undoLatestAction", {});
    expect(await archive.names()).toEqual(three);
  });

  it("renames the photo of the menu and keeps its extension", async () => {
    await openGrid();
    fireEvent.contextMenu(tile("b.jpg"));
    fireEvent.click(screen.getByRole("menuitem", { name: t.renamePhotoAction }));
    const field = screen.getByLabelText(t.renamePhotoLabel);
    expect(valueOf(field)).toBe("b");
    fireEvent.change(field, { target: { value: "Grand-maman" } });
    fireEvent.click(screen.getByRole("button", { name: t.renamePhotoConfirm }));
    await waitFor(async () =>
      expect(await archive.names()).toEqual(["1978/a.jpg", "1978/c.jpg", "1978/Grand-maman.jpg"]),
    );
  });

  it("moves several photos to a folder found without accents, or to a new one", async () => {
    await openGrid([...three, "Noël/z.jpg"]);
    const openMove = (typed: string) => {
      fireEvent.click(screen.getByRole("menuitem", { name: t.movePhotosAction }));
      const field = screen.getByLabelText(t.movePhotosSearchPlaceholder);
      fireEvent.change(field, { target: { value: typed } });
    };
    const countIn = async (folder: string) =>
      (await archive.names()).filter((name) => name.startsWith(`${folder}/`)).length;

    fireEvent.click(tile("a.jpg"));
    fireEvent.click(tile("c.jpg"), { ctrlKey: true });
    fireEvent.contextMenu(tile("a.jpg"));
    openMove("noel");
    fireEvent.click(screen.getByRole("button", { name: t.movePhotosConfirm }));
    await waitFor(async () => expect(await countIn("Noël")).toBe(3));
    expect(await countIn("1978")).toBe(1);

    await waitFor(() => expect(findTile("a.jpg")).toBeUndefined());
    fireEvent.contextMenu(tile("b.jpg"));
    openMove("Chalet");
    fireEvent.click(screen.getByRole("button", { name: t.movePhotosCreateConfirm }));
    // The reason of a refusal says more than a missing photo.
    await waitFor(async () => {
      const { lastError } = await archive.call("getSnapshot", {});
      expect([await countIn("Chalet"), lastError ?? null]).toEqual([1, null]);
    });
  });

  const albums = async () => (await archive.call("getSnapshot", {})).albums;
  const favorites = { text: "", tokens: [], filter: "favorites" as const };

  it("puts photos in an album found without accents, or in a new one", async () => {
    await open(three.slice(0, 2));
    await archive.call("createAlbum", { name: "Été", filePaths: [] });
    await archive.call("createAlbum", { name: "Étoiles", search: favorites });
    await renderStudio();
    await selectPhoto("a.jpg");
    fireEvent.keyDown(window, { key: "a", ctrlKey: true });

    const openAdd = async () => {
      fireEvent.contextMenu(screen.getAllByAltText("a.jpg")[0]);
      fireEvent.click(await screen.findByRole("menuitem", { name: t.albumAddAction }));
      return screen.findByRole("textbox", { name: t.albumSearchPlaceholder });
    };
    const field = await openAdd();
    // A smart album chooses its photos itself.
    expect(screen.getAllByRole("option").map((row) => row.textContent)).not.toContain("Étoiles");
    fireEvent.change(field, { target: { value: "ete" } });
    fireEvent.click(screen.getByRole("button", { name: t.albumAddConfirm }));
    const countOf = async (name: string) =>
      (await albums()).find((album) => album.name === name)?.photoCount;
    await waitFor(async () => expect(await countOf("Été")).toBe(2));

    fireEvent.change(await openAdd(), { target: { value: "Noël" } });
    fireEvent.click(screen.getByRole("button", { name: t.albumCreateConfirm }));
    await waitFor(async () => expect(await countOf("Noël")).toBe(2));
  });

  it("keeps the photos and the selection while the list is read again", async () => {
    await open(three.slice(0, 2));
    await renderStudio();
    await selectPhoto("a.jpg");
    await archive.addFile("1978/c.jpg");
    await archive.host("lookAgain", null);
    const snapshot = await archive.call("getSnapshot", {});
    act(() => followFiles(snapshot));
    expect(screen.getAllByAltText("b.jpg").length).toBeGreaterThan(0);
    await screen.findAllByAltText("c.jpg");
    fireEvent.keyDown(window, { key: "5" });
    await onDisk("1978/a.jpg", { rating: 5 });
    await untouched("1978/b.jpg");
  });

  it("takes photos out of an album with the Delete key, and never trashes them", async () => {
    await open(three.slice(0, 2));
    const filePaths = await archive.pathsOf(three.slice(0, 2));
    await archive.call("createAlbum", { name: "Mamie", filePaths });
    await renderStudio("gallery", { album: (await albums())[0] });
    await selectPhoto("a.jpg");
    fireEvent.keyDown(window, { key: "Backspace" });
    await waitFor(async () => expect((await albums())[0].photoCount).toBe(1));
    expect(await archive.names()).toEqual(three.slice(0, 2));
  });

  it("changes what a smart album looks for, and only when the person says so", async () => {
    await open(three);
    await archive.write("1978/a.jpg", { favorite: true });
    const search = { text: "", tokens: [], filter: "favorites" as const };
    await archive.call("createAlbum", { name: "Étoiles", search });
    const { albums } = await archive.call("getSnapshot", {});
    await renderStudio("icons", { album: albums[0] });
    expect(screen.queryByRole("button", { name: t.updateAlbumAction })).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(`^${t.studioFilterMissingDate}`) }),
    );
    fireEvent.click(await screen.findByRole("button", { name: t.updateAlbumAction }));
    await waitFor(async () => {
      const after = await archive.call("getSnapshot", {});
      expect(after.albums[0].search?.filter).toBe("missingDate");
    });
  });

  it("opens a smart album with its search, and saves a search as a smart album", async () => {
    await open(three.slice(0, 2));
    await archive.write("1978/a.jpg", { rating: 5 });
    await archive.call("createAlbum", { name: "Étoiles", search: favorites });
    await renderStudio("gallery", { album: (await albums())[0] });
    expect(screen.queryAllByAltText("b.jpg")).toEqual([]);
    expect(screen.queryByRole("button", { name: t.saveSearchAction })).toBeNull();
    cleanup();

    await renderStudio();
    await screen.findAllByAltText("b.jpg");
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t.studioFilterFavorites) }));
    fireEvent.click(screen.getByRole("button", { name: t.saveSearchAction }));
    fireEvent.change(await screen.findByRole("textbox", { name: t.albumNameLabel }), {
      target: { value: "Favoris" },
    });
    fireEvent.click(screen.getByRole("button", { name: t.albumCreateConfirm }));
    await waitFor(async () =>
      expect((await albums()).find((album) => album.name === "Favoris")?.search).toEqual(favorites),
    );
  });

  it("plays the voice kept beside the photo, and puts only the voice in the trash", async () => {
    await open([...three.slice(0, 2), "1978/a.m4a"]);
    const notices: string[] = [];
    await renderStudio("gallery", { notices });
    await selectPhoto("a.jpg");
    fireEvent.click(await screen.findByRole("button", { name: t.voiceListenButton }));
    await screen.findByRole("slider", { name: t.voicePositionLabel });
    const sound = document.querySelector("audio")?.getAttribute("src");
    expect(sound).toMatch(/^data:audio\/mp4;base64,\w+/);

    fireEvent.click(screen.getByRole("button", { name: t.voiceRemoveAction }));
    await waitFor(() => expect(notices).toContain(t.voiceRemovedNotice));
    const [filePath] = await archive.pathsOf(["1978/a.jpg"]);
    expect((await archive.call("getPhotoVoice", { filePath })).path).toBeNull();
    await archive.call("undoLatestAction", {});
    expect((await archive.call("getPhotoVoice", { filePath })).path).toMatch(/a\.m4a$/);
  });

  it("says why it cannot listen, and can try again", async () => {
    await open(["1978/a.jpg"]);
    const errors = await renderStudio();
    await selectPhoto("a.jpg");
    // Only the Windows app listens by itself: the engine of this test refuses, as without a microphone.
    fireEvent.click(await screen.findByRole("button", { name: t.voiceTellButton }));
    await waitFor(() => expect(errors).toHaveLength(1));
    const button = screen.getByRole("button", { name: t.voiceTellButton });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect((await archive.call("finishStory", {})).transcript).toBe("");
  });

  it("completes what the photo already says with a story, and never replaces it alone", async () => {
    await open(["1978/a.jpg"]);
    await archive.write("1978/a.jpg", {
      caption: "Noël chez Mamie",
      people: ["Rose"],
      exifDateString: "1985:12:25 00:00:00",
    });
    const photo = await archive.photo("1978/a.jpg");
    const [paths, items] = [[photo.filePath], [photo]];
    const { result } = renderHook(() => {
      const draft = usePhotoDraft("fr", paths, items);
      return { draft, told: useToldStory(draft, describeSelection(items, "fr", t), ["Rose"]) };
    });
    await act(() => result.current.told.fill("C'était en juillet 1978 à Montréal avec Paul"));

    const { draft, told } = result.current;
    expect(draft.caption).toBe("Noël chez Mamie. C'était en juillet 1978 à Montréal avec Paul");
    expect(draft.people).toBe("Rose, Paul");
    expect(draft.place.chosen?.city).toBe("Montréal");
    // The photo has another date: the person decides.
    expect(draft.date).toBe("");
    expect(told.choices).toMatchObject({ date: "Juillet 1978", place: null });

    act(() => draft.clear());
    expect(result.current.told.choices).toBeNull();
  });

  it("leaves out the photos that another filter hides, and keeps the circle for one more", async () => {
    await open(three);
    await archive.write("1978/b.jpg", { favorite: true });
    await renderStudio("icons");
    fireEvent.click(screen.getByRole("button", { name: t.studioSelectAll }));
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(`^${t.studioFilterFavorites}`) }),
    );
    await waitFor(() => expect(screen.queryByAltText("a.jpg")).toBeNull());
    fireEvent.keyDown(window, { key: "4" });
    await waitFor(async () => expect((await archive.photo("1978/b.jpg")).rating).toBe(4));
    expect((await archive.photo("1978/a.jpg")).rating ?? 0).toBe(0);

    // An empty filter says so, and shows everything again.
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(`^${t.studioFilterFavorites}`) }),
    );
    await screen.findByText(t.studioNothingInFilter);
    fireEvent.click(screen.getByRole("button", { name: t.studioShowAllPhotos }));
    const shownTile = async (name: string) => {
      await screen.findByAltText(name);
      return tile(name);
    };
    const circle = async (name: string) =>
      (await shownTile(name)).getElementsByClassName("studio-tile-check")[0];
    fireEvent.click(await shownTile("a.jpg"));
    fireEvent.click(await circle("c.jpg"));
    expect((await shownTile("a.jpg")).className).toContain("is-selected");
    expect((await shownTile("c.jpg")).className).toContain("is-selected");
    fireEvent.click(await circle("a.jpg"));
    expect((await shownTile("a.jpg")).className).not.toContain("is-selected");
  });

  it("sorts by date, with the photos without a date at the end", async () => {
    await open(three);
    await archive.write("1978/b.jpg", { exifDateString: "1981:01:01 00:00:00" });
    await archive.write("1978/c.jpg", { exifDateString: "1964:12:25 00:00:00" });
    await renderStudio("icons");
    const shows = (order: string[]) =>
      waitFor(() =>
        expect(
          Array.from(document.querySelectorAll(".studio-tile-name"), (name) => name.textContent),
        ).toEqual(order),
      );
    const sortBy = (value: string) =>
      fireEvent.change(screen.getByLabelText(t.photoSortLabel), { target: { value } });
    await shows(names);
    sortBy("oldest");
    await shows(["c.jpg", "b.jpg", "a.jpg"]);
    sortBy("newest");
    await shows(["b.jpg", "c.jpg", "a.jpg"]);
    sortBy("name");
    await shows(names);
  });
});
