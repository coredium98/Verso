import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { versoBridge } from "../bridge/client";
import { SameEvents, UnclearFolders } from "../components/SameEvents";
import type { RunCommand } from "../hooks/usePhotoFiles";
import { useSameEvents } from "../hooks/useSameEvents";
import { useScanInsights } from "../hooks/useScanInsights";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { AppSnapshot, MediaMetadataDTO, MediaMetadataPatchDTO } from "../types/domain";
import { albumSource } from "../utils/albums";
import { eventName, sharedDate } from "../utils/sharedDetails";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");

let archive: Archive | undefined;

afterEach(async () => {
  cleanup();
  await archive?.close();
  archive = undefined;
});

function photo(filename: string, details: Partial<MediaMetadataDTO> = {}): MediaMetadataDTO {
  return {
    filePath: `/archive/Boîte/${filename}`,
    filename,
    mediaKind: "photo",
    relativeFolder: "Boîte",
    fileSizeBytes: 1,
    modifiedAtUnixMs: 1,
    isCloudEvicted: false,
    ...details,
  } as MediaMetadataDTO;
}

function place(city: string, photoCount: number, sublocation: string | null = null) {
  return { gps: null, sublocation, city, state: null, country: null, photoCount };
}

describe("what the photos of an event share", () => {
  it("prefers an exact day to a vague one, and names a place only when it is sure", () => {
    const photos = [
      photo("1.jpg", { captureDateRaw: "1974:07:01 12:00:00" }),
      photo("2.jpg", { captureDateRaw: "1974:07:01 12:00:00" }),
      photo("3.jpg", { captureDateRaw: "1974:07:12 15:20:00" }),
      photo("4.jpg"),
    ];
    const date = sharedDate(photos, "fr");
    expect(date).toMatchObject({
      label: "12 juillet 1974",
      patch: { exifDateString: "1974:07:12 12:00:00" },
      filePaths: ["/archive/Boîte/4.jpg"],
    });
    const shared = { choices: [place("Percé", 2)], isSure: true, missing: [] };
    expect(eventName(photos, date, shared)).toBe("Percé, 12 juillet 1974");
    expect(eventName(photos, date, { ...shared, isSure: false })).toBe("12 juillet 1974");
    // Only the month is known: the photos must not receive a made-up day.
    const vague = sharedDate(photos.slice(0, 2), "fr");
    expect(vague?.label).toBe("Juillet 1974");
    expect(vague?.patch.exifDateString).toBe("1974:07:01 12:00:00");
  });

  it("has nothing to give without a date or a place", () => {
    const photos = [photo("1.jpg"), photo("2.jpg")];
    expect(sharedDate(photos, "fr")).toBeNull();
    expect(eventName(photos, null, null)).toBe("Boîte");
  });
});

/**
 * Four real photos of one folder, with these details. The engine groups them by itself: they show
 * the same place, and they are side by side.
 */
async function openAlbum(details: MediaMetadataPatchDTO[]) {
  const files = ["1.jpg", "2.jpg", "3.jpg", "4.jpg"].map((name) => `Boîte/${name}`);
  const opened = await openArchive(files);
  archive = opened;
  await opened.call("setGlobalPause", { paused: true });
  for (const [index, patch] of details.entries()) await opened.write(files[index], patch);
  for (const [index, file] of files.entries()) {
    // The hashes are far from each other: these are four pictures, not four copies.
    await opened.saveAnalysis(file, { dhash: 63 * 64 ** index, featurePrint: [1, 0.1, 0] });
  }
  // The engine reads the paper and the clothes in the pictures.
  const folder = { ruleID: opened.ruleID, relativeSubfolderPath: null };
  await opened.call("analyzeFolderScans", { ...folder, forceIndex: true });
  return {
    ...opened,
    paths: await opened.pathsOf(files),
    /** What the engine still proposes. */
    waiting: async () => (await opened.call("findEvents", folder)).groups,
    /** One detail of each photo, on the disk. */
    each: async (detail: "captureDateRaw" | "city" | "sublocation") =>
      (await Promise.all(files.map(opened.photo))).map((item) => item[detail] ?? null),
  };
}

type Album = Awaited<ReturnType<typeof openAlbum>>;

const runCommand: RunCommand = async (command, payload) =>
  (await versoBridge.invoke(command, payload)) as AppSnapshot;

interface SectionProps {
  ruleID: string;
  start: MediaMetadataDTO[];
  notices: string[];
}

function Section({ ruleID, start, notices }: SectionProps) {
  const [items, setItems] = useState(start);
  const folder = { ruleID, relativeSubfolderPath: null, items, streamingMetadata: false };
  const { dismissedKeys, dismiss } = useScanInsights(folder);
  const found = useSameEvents({ ...folder, dismissedKeys, dismiss });
  if (found.events.length === 0) return null;
  return (
    <SameEvents
      found={found}
      language="fr"
      t={t}
      runCommand={runCommand}
      onQuickLook={() => {}}
      onEdited={({ updatedItems = [] }, notice) => {
        const updated = new Map(updatedItems.map((item) => [item.filePath, item]));
        setItems((current) => current.map((item) => updated.get(item.filePath) ?? item));
        notices.push(notice);
      }}
      onStatusNotice={(notice) => notices.push(notice)}
      onError={(message) => notices.push(message)}
    />
  );
}

/** The events of the folder, and what the window tells the person. */
async function renderEvents({ call, ruleID }: Album) {
  const notices: string[] = [];
  const start = await call("listFolderMedia", { ruleID });
  render(<Section ruleID={ruleID} start={start} notices={notices} />);
  return notices;
}

const openDialog = async (label: string) => {
  fireEvent.click(await screen.findByText(label));
  return within(await screen.findByTestId("same-event-dialog"));
};

/**
 * Clicks as soon as the button can be used. The check and the click are one step: a new reading of
 * the folder can disable the button again for a moment.
 */
const click = (button: HTMLElement) =>
  waitFor(() => {
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);
  });

/** Everything was written, and the section has nothing more to propose. */
const isDone = async ({ waiting }: Album) => {
  await waitFor(() => expect(screen.queryByTestId("same-events-section")).toBeNull());
  await waitFor(async () => expect(await waiting()).toEqual([]));
};

const DAY = "1974:07:12 15:20:00";
const NOON = "1974:07:12 12:00:00";

it("groups the photos that the person keeps", async () => {
  const album = await openAlbum([{ exifDateString: DAY }]);
  const { call, paths, each } = album;
  const notices = await renderEvents(album);
  await screen.findByText("4 photo(s) · Même décor, même papier, côte à côte dans le dossier");
  const dialog = await openDialog(t.sameEventOpen);
  fireEvent.click(dialog.getByLabelText("3.jpg"));
  expect(dialog.getByLabelText("3.jpg").getAttribute("aria-pressed")).toBe("false");
  dialog.getByText(fill(t.sameEventDateOption, { value: "12 juillet 1974", count: 2 }));
  const name = dialog.getByLabelText<HTMLInputElement>(t.albumNameLabel);
  expect(name.value).toBe("12 juillet 1974");
  fireEvent.change(name, { target: { value: " Au lac " } });
  await click(dialog.getByText(fill(t.sameEventConfirm, { count: 3 })));

  await isDone(album);
  expect(await each("captureDateRaw")).toEqual([DAY, NOON, null, NOON]);
  const { albums } = await call("getSnapshot", {});
  expect(albums).toMatchObject([{ name: "Au lac", photoCount: 3 }]);
  const inAlbum = await call("listFolderMedia", { ruleID: albumSource(albums[0]).id });
  expect(inAlbum.map(({ filename }) => filename).sort()).toEqual(["1.jpg", "2.jpg", "4.jpg"]);
  expect(notices.at(-1)).toBe(fill(t.sameEventDoneNotice, { album: "Au lac", count: 2 }));

  // The three photos are one event from now on. The one that was taken out is not in it.
  await call("applyMetadataBatch", { filePaths: [paths[0]], patch: { city: "Magog" } });
  expect(await album.waiting()).toMatchObject([
    { isConfirmed: true, filePaths: [paths[0], paths[1], paths[3]] },
  ]);
});

it("never proposes again what the person refused", async () => {
  const album = await openAlbum([{ exifDateString: DAY }]);
  await renderEvents(album);
  await click(await screen.findByText(t.suggestionDismissAction));
  await isDone(album);
  expect(await album.each("captureDateRaw")).toEqual([DAY, null, null, null]);
  expect((await album.call("getSnapshot", {})).albums).toEqual([]);
});

describe("the folders without any proposal", () => {
  it("says why nothing is proposed when the order of the photos does not help", () => {
    render(<UnclearFolders folders={["Boîte", ""]} t={t} />);
    const folders = `Boîte, ${t.sameEventsThisFolder}`;
    expect(screen.getByText(fill(t.sameEventsUnclear, { folders }))).toBeTruthy();
  });

  it("names a few folders and counts the others", () => {
    render(<UnclearFolders folders={["A", "B", "C", "D", "E"]} t={t} />);
    const others = fill(t.sameEventsOtherFolders, { count: 2 });
    const folders = `A, B, C, ${others}`;
    expect(screen.getByText(fill(t.sameEventsUnclear, { folders }))).toBeTruthy();
  });
});

describe("the place of an event", () => {
  it("chooses nothing when the photos have different places", async () => {
    const album = await openAlbum([{ city: "Magog" }, { city: "Percé" }]);
    await renderEvents(album);
    const dialog = await openDialog(t.sameEventOpen);
    await dialog.findByText(t.sameEventPlacesDiffer);
    expect(dialog.getByLabelText<HTMLInputElement>(t.sameEventNoPlace).checked).toBe(true);
    await click(dialog.getByText(fill(t.sameEventConfirm, { count: 4 })));
    // The confirmed event does not ask for a place again.
    await isDone(album);
    expect(await album.each("city")).toEqual(["Magog", "Percé", null, null]);
  });

  it("gives the place that the person chose, only to the photos without one", async () => {
    const album = await openAlbum([{ city: "Magog" }, { city: "Percé" }]);
    await renderEvents(album);
    const dialog = await openDialog(t.sameEventOpen);
    fireEvent.click(await dialog.findByLabelText("Percé · 1 photo(s)"));
    await click(dialog.getByText(fill(t.sameEventConfirm, { count: 4 })));
    await isDone(album);
    expect(await album.each("city")).toEqual(["Magog", "Percé", "Percé", "Percé"]);
  });

  it("proposes what a wide and a close place share, and leaves the closer one to the person", async () => {
    const album = await openAlbum([{ city: "Magog" }, { city: "Magog", sublocation: "Chalet" }]);
    await renderEvents(album);
    const dialog = await openDialog(t.sameEventOpen);
    const wide = await dialog.findByLabelText<HTMLInputElement>("Magog · 2 photo(s)");
    expect(wide.checked).toBe(true);
    dialog.getByLabelText("Chalet, Magog · 1 photo(s)");
    await click(dialog.getByText(fill(t.sameEventConfirm, { count: 4 })));
    await isDone(album);
    expect(await album.each("city")).toEqual(["Magog", "Magog", "Magog", "Magog"]);
    expect(await album.each("sublocation")).toEqual([null, "Chalet", null, null]);
  });

  it("completes a confirmed event that got a place since", async () => {
    const album = await openAlbum([]);
    await album.call("answerEvent", { filePaths: album.paths, isSameEvent: true });
    await album.write("Boîte/1.jpg", { city: "Magog" });
    await album.write("Boîte/2.jpg", { city: "Magog" });
    await renderEvents(album);
    await screen.findByText(fill(t.sameEventConfirmed, { count: 2 }));
    const dialog = await openDialog(t.sameEventCompleteOpen);
    expect(dialog.queryByText(t.sameEventAlbumOption)).toBeNull();
    fireEvent.click(dialog.getByLabelText("4.jpg"));
    await click(dialog.getByText(t.sameEventCompleteConfirm));
    // The photo that was taken out stays as it is, and is not asked about again.
    await isDone(album);
    expect(await album.each("city")).toEqual(["Magog", "Magog", "Magog", null]);
  });
});
