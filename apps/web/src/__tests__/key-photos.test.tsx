import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { versoBridge } from "../bridge/client";
import { KeyPhotoEvent, KeyPhotos } from "../components/KeyPhotos";
import type { RunCommand } from "../hooks/usePhotoFiles";
import { useKeyPhotos } from "../hooks/useKeyPhotos";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type {
  ApplyMetadataBatchResultDTO,
  AppSnapshot,
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
} from "../types/domain";
import { openArchive, type Archive } from "./archive";
import { findTodo } from "./findTodo";
import { useTodoOfAlbum } from "./useTodoOfAlbum";

const t = getCatalog("fr");

let archive: Archive | undefined;

afterEach(async () => {
  cleanup();
  await archive?.close();
  archive = undefined;
});

const lake = ["a1", "a2", "a3", "a4"];
const church = ["b1", "b2", "b3"];
/** What the analysis sees in the pictures: two places that have nothing in common. */
const LAKE = [1, 0.1, 0];
const CHURCH = [0, 1, 0.1];

const fileOf = (name: string) => `Boîte/${name}.jpg`;

/**
 * Real photos of one folder, with these details. The engine finds the events by itself, and the
 * photo of each one to ask about: the one in the middle.
 */
async function openAlbum(names: string[], details: Record<string, MediaMetadataPatchDTO> = {}) {
  const opened = await openArchive(names.map(fileOf));
  archive = opened;
  await opened.call("setGlobalPause", { paused: true });
  for (const [name, patch] of Object.entries(details)) await opened.write(fileOf(name), patch);
  for (const [index, name] of names.entries()) {
    const featurePrint = lake.includes(name) ? LAKE : CHURCH;
    // The hashes are far from each other: these are different pictures, not copies.
    await opened.saveAnalysis(fileOf(name), { dhash: 63 * 64 ** index, featurePrint });
  }
  // The engine reads the paper and the clothes in the pictures.
  const folder = { ruleID: opened.ruleID, relativeSubfolderPath: null };
  await opened.call("analyzeFolderPeople", { ...folder, forceIndex: true });
  return {
    ...opened,
    /** The date of each of these photos, on the disk. */
    datesOf: (some: string[]) =>
      Promise.all(
        some.map(async (name) => (await opened.photo(fileOf(name))).captureDateRaw ?? null),
      ),
    /** What the engine would show the next time. */
    waiting: () => findTodo(opened),
  };
}

const runCommand: RunCommand = async (command, payload) =>
  (await versoBridge.invoke(command, payload)) as AppSnapshot;

function Album({ ruleID, start }: { ruleID: string; start: MediaMetadataDTO[] }) {
  const { todo, refresh, dismiss, show } = useTodoOfAlbum(ruleID, start);
  const found = useKeyPhotos(ruleID, todo?.keyPhotos);
  const undo = async () => show((await versoBridge.invoke("undoMetadataBatch")).updatedItems);
  const answers = {
    t,
    dismiss,
    refresh,
    onEdited: ({ updatedItems }: ApplyMetadataBatchResultDTO) => show(updatedItems),
    onError: (message: string) => {
      throw new Error(message);
    },
  };
  return (
    <>
      <output data-testid="left">{found.photos.length}</output>
      <button type="button" onClick={() => void undo()}>
        {t.undoRenameAction}
      </button>
      <button type="button" onClick={() => void refresh()}>
        read again
      </button>
      <KeyPhotos {...answers} found={found} language="fr" onQuickLook={() => {}} />
      <KeyPhotoEvent {...answers} found={found} runCommand={runCommand} onStatusNotice={() => {}} />
    </>
  );
}

async function renderAlbum({ call, ruleID }: Archive) {
  render(<Album ruleID={ruleID} start={await call("listFolderMedia", { ruleID })} />);
  await screen.findByTestId("key-photos");
}

const shownPhoto = () => screen.getByRole("button", { name: /\.jpg$/, pressed: true }).title;
const when = () => screen.queryByLabelText<HTMLInputElement>(t.studioWhenHeading);
const where = () => screen.queryByLabelText(t.studioWhereHeading);
const left = () => screen.getByTestId("left").textContent;

function typeDate(text: string) {
  fireEvent.change(screen.getByLabelText(t.studioWhenHeading), { target: { value: text } });
}

/**
 * Clicks as soon as the button can be used. The check and the click are one step: a new reading of
 * the folder can disable the button again for a moment.
 */
const click = (button: HTMLElement) =>
  waitFor(() => {
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);
  });

it("writes in the photo that the person recognizes, then opens its event, then goes on", async () => {
  const album = await openAlbum([...lake, ...church]);
  await renderAlbum(album);
  screen.getByText(fill(t.keyPhotoBothReason, { count: 3 }));
  expect(shownPhoto()).toBe("a2.jpg");
  const save = () => screen.getByText<HTMLButtonElement>(t.keyPhotoSave);
  expect(save().disabled).toBe(true);
  typeDate("pas une date");
  await waitFor(() => expect(save().disabled).toBe(true));

  typeDate("12 juillet 1974");
  const strip = within(screen.getByRole("group", { name: t.keyPhotoOthers }));
  fireEvent.click(strip.getByLabelText("a4.jpg"));
  // What is typed stays: it is the same event.
  expect(shownPhoto()).toBe("a4.jpg");
  fireEvent.click(save());

  const dialog = within(await screen.findByTestId("same-event-dialog"));
  const day = "1974:07:12 12:00:00";
  expect(await album.datesOf(lake)).toEqual([null, null, null, day]);
  // Only now can the other photos receive the date.
  await dialog.findByText(fill(t.sameEventDateOption, { value: "12 juillet 1974", count: 3 }));
  const confirm = dialog.getByText(fill(t.sameEventConfirm, { count: 4 }));
  await click(confirm);

  await waitFor(() => expect(shownPhoto()).toBe("b2.jpg"));
  expect(screen.queryByTestId("same-event-dialog")).toBeNull();
  expect(when()?.value).toBe("");
  expect(await album.datesOf(lake)).toEqual([day, day, day, day]);
  expect(await album.datesOf(church)).toEqual([null, null, null]);
  const { albums } = await album.call("getSnapshot", {});
  expect(albums).toMatchObject([{ name: "12 juillet 1974", photoCount: 4 }]);
  await waitFor(async () => expect((await album.waiting()).keyPhotos).toHaveLength(1));
});

it("keeps what is typed when the analysis adds an earlier photo to the event", async () => {
  const album = await openAlbum(["a2", "a3", "a4"]);
  // The analysis did not see this one yet.
  await album.addFile(fileOf("a1"));
  await album.lookAgain();
  await renderAlbum(album);
  typeDate("juillet 1974");
  await album.saveAnalysis(fileOf("a1"), { dhash: 7, featurePrint: LAKE });
  const folder = { ruleID: album.ruleID, relativeSubfolderPath: null };
  await album.call("analyzeFolderPeople", { ...folder, forceIndex: true });
  fireEvent.click(screen.getByText("read again"));
  await waitFor(() =>
    expect(
      within(screen.getByRole("group", { name: t.keyPhotoOthers })).queryByLabelText("a1.jpg"),
    ).not.toBeNull(),
  );
  expect(when()?.value).toBe("juillet 1974");
});

it("goes on when the window of the event is closed, and an undo asks again", async () => {
  const album = await openAlbum([...lake, ...church]);
  await renderAlbum(album);
  typeDate("1974");
  await click(screen.getByText(t.keyPhotoSave));
  const dialog = within(await screen.findByTestId("same-event-dialog"));
  await click(dialog.getByText(t.cancelAction));

  await waitFor(() => expect(shownPhoto()).toBe("b2.jpg"));
  expect(await album.datesOf(lake)).toEqual([null, "1974:01:01 12:00:00", null, null]);
  expect(left()).toBe("1");
  fireEvent.click(screen.getByText(t.undoRenameAction));
  await waitFor(() => expect(left()).toBe("2"));
  expect(await album.datesOf(lake)).toEqual([null, null, null, null]);
});

it("asks only for what no photo of the event has", async () => {
  const album = await openAlbum([...lake, ...church], {
    a1: { exifDateString: "1974:07:12 12:00:00" },
    b3: { city: "Percé" },
  });
  await renderAlbum(album);
  screen.getByText(fill(t.keyPhotoPlaceReason, { count: 3 }));
  expect(when()).toBeNull();
  expect(where()).not.toBeNull();
  await click(screen.getByText(t.keyPhotoUnknown));
  await screen.findByText(fill(t.keyPhotoDateReason, { count: 2 }));
  expect(when()).not.toBeNull();
  expect(where()).toBeNull();
});

it("never asks again about an event that nobody knows", async () => {
  const album = await openAlbum([...lake, ...church]);
  await renderAlbum(album);
  expect((await album.waiting()).keyPhotos).toHaveLength(2);
  await click(screen.getByText(t.keyPhotoUnknown));
  await waitFor(() => expect(shownPhoto()).toBe("b2.jpg"));
  await click(screen.getByText(t.keyPhotoUnknown));
  await waitFor(() => expect(screen.queryByTestId("key-photos")).toBeNull());
  await waitFor(async () => expect((await album.waiting()).keyPhotos).toEqual([]));
});

it("keeps the event open after the last answer, even when nothing else is missing", async () => {
  const album = await openAlbum(church, { b2: { city: "Percé" } });
  await renderAlbum(album);
  screen.getByText(fill(t.keyPhotoDateReason, { count: 2 }));
  typeDate("1974");
  await click(screen.getByText(t.keyPhotoSave));
  const dialog = within(await screen.findByTestId("same-event-dialog"));
  expect(left()).toBe("0");
  await click(dialog.getByText(t.sameEventRefuse));
  await waitFor(() => expect(screen.queryByTestId("key-photos")).toBeNull());
  // The date stays on the photo that was recognized, and the others are not a group any more.
  expect(await album.datesOf(church)).toEqual([null, "1974:01:01 12:00:00", null]);
  await waitFor(async () =>
    expect(await album.waiting()).toMatchObject({ events: [], keyPhotos: [] }),
  );
});
