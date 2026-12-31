import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { KeyPhotos } from "../components/KeyPhotos";
import { useSameEvents } from "../hooks/useSameEvents";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { AppSnapshot, KeyPhotoDTO, MediaMetadataDTO } from "../types/domain";

const t = getCatalog("fr");

afterEach(() => {
  cleanup();
  delete window.webkit;
});

const path = (name: string) => `/archive/Boîte/${name}.jpg`;

function photo(name: string, details: Partial<MediaMetadataDTO> = {}): MediaMetadataDTO {
  return {
    filePath: path(name),
    filename: `${name}.jpg`,
    mediaKind: "photo",
    relativeFolder: "Boîte",
    fileSizeBytes: 1,
    modifiedAtUnixMs: 1,
    isCloudEvicted: false,
    ...details,
  };
}

function event(names: string[], shown: string): KeyPhotoDTO {
  const filePaths = names.map(path);
  const groupID = `event-${filePaths[0]}`;
  return {
    filePath: path(shown),
    event: { groupID, filePaths, clues: ["scene"], isConfirmed: false, place: null },
  };
}

const lake = ["a1", "a2", "a3", "a4"];
const church = ["b1", "b2", "b3"];

type Edit = { filePaths: string[]; patch: { exifDateString?: string; city?: string } };

/** The album, with a host that writes what it is asked to write. */
function open(start: MediaMetadataDTO[], keyPhotos: KeyPhotoDTO[]) {
  const sent: Array<[string, unknown]> = [];
  const host = { undo: () => {} };
  window.webkit = {
    messageHandlers: {
      verso: {
        postMessage: async (raw: unknown) => {
          const { command, payload } = raw as { command: string; payload: unknown };
          if (!command.startsWith("find")) sent.push([command, payload]);
          const answers: Record<string, unknown> = {
            findEvents: { groups: [], unclearFolders: [], keyPhotos },
            findSharedPlaces: [null],
            searchPlaces: [],
            applyMetadataBatch: { updatedCount: 1, failedCount: 0, canUndoMetadata: true },
            answerEvent: null,
          };
          return JSON.stringify({ ok: true, data: answers[command] });
        },
      },
    },
  };

  function Album() {
    const [items, setItems] = useState(start);
    const [dismissedKeys, setDismissedKeys] = useState(new Set<string>());
    const found = useSameEvents({
      ruleID: "rule",
      relativeSubfolderPath: null,
      items,
      streamingMetadata: false,
      dismissedKeys,
      dismiss: (keys) => {
        sent.push(["dismiss", keys]);
        setDismissedKeys((known) => new Set([...known, ...keys]));
      },
    });
    host.undo = () => setItems(start);
    return (
      <>
        <output data-testid="left">{found.key.photos.length}</output>
        <KeyPhotos
          found={found}
          language="fr"
          t={t}
          runCommand={async (command, payload) => {
            sent.push([command, payload]);
            return { lastError: null } as AppSnapshot;
          }}
          onQuickLook={() => {}}
          onEdited={() => {
            const { filePaths, patch } = sent[sent.length - 1][1] as Edit;
            setItems((current) =>
              current.map((item) =>
                filePaths.includes(item.filePath)
                  ? { ...item, captureDateRaw: patch.exifDateString, city: patch.city }
                  : item,
              ),
            );
          }}
          onStatusNotice={() => {}}
          onError={() => {}}
        />
      </>
    );
  }
  render(<Album />);
  return { sent, host };
}

const album = [...lake, ...church].map((name) => photo(name));
const keys = [event(lake, "a2"), event(church, "b1")];
const shownPhoto = () => screen.getByRole("button", { name: /\.jpg$/, pressed: true }).title;
const when = () => screen.queryByLabelText(t.studioWhenHeading);
const where = () => screen.queryByLabelText(t.studioWhereHeading);

function typeDate(text: string) {
  fireEvent.change(screen.getByLabelText(t.studioWhenHeading), { target: { value: text } });
}

it("writes in the photo that the person recognizes, then opens its event, then goes on", async () => {
  const { sent } = open(album, keys);
  await screen.findByText(fill(t.keyPhotoBothReason, { count: 3 }));
  expect(shownPhoto()).toBe("a2.jpg");
  const save = () => screen.getByText(t.keyPhotoSave) as HTMLButtonElement;
  expect(save().disabled).toBe(true);
  typeDate("pas une date");
  expect(save().disabled).toBe(true);

  typeDate("12 juillet 1974");
  const strip = within(screen.getByRole("group", { name: t.keyPhotoOthers }));
  fireEvent.click(strip.getByLabelText("a4.jpg"));
  // What is typed stays: it is the same event.
  expect(shownPhoto()).toBe("a4.jpg");
  fireEvent.click(save());

  const dialog = within(await screen.findByTestId("same-event-dialog"));
  expect(sent).toHaveLength(1);
  expect(sent[0][1]).toMatchObject({
    filePaths: [path("a4")],
    patch: { exifDateString: "1974:07:12 12:00:00" },
  });
  // Only now can the other photos receive the date.
  dialog.getByText(fill(t.sameEventDateOption, { value: "12 juillet 1974", count: 3 }));
  const confirm = dialog.getByText(fill(t.sameEventConfirm, { count: 4 })) as HTMLButtonElement;
  await waitFor(() => expect(confirm.disabled).toBe(false));
  fireEvent.click(confirm);

  await waitFor(() => expect(shownPhoto()).toBe("b1.jpg"));
  expect(screen.queryByTestId("same-event-dialog")).toBeNull();
  expect((when() as HTMLInputElement).value).toBe("");
  expect(sent.map(([command]) => command)).toEqual([
    "applyMetadataBatch",
    "applyMetadataBatch",
    "createAlbum",
    "answerEvent",
  ]);
  expect(sent[1][1]).toMatchObject({ filePaths: [path("a1"), path("a2"), path("a3")] });
});

it("goes on when the window of the event is closed, and an undo asks again", async () => {
  const { sent, host } = open(album, keys);
  await screen.findByTestId("key-photos");
  typeDate("1974");
  fireEvent.click(screen.getByText(t.keyPhotoSave));
  const dialog = within(await screen.findByTestId("same-event-dialog"));
  fireEvent.click(dialog.getByText(t.cancelAction));

  await waitFor(() => expect(shownPhoto()).toBe("b1.jpg"));
  expect(sent).toHaveLength(1);
  expect(screen.getByTestId("left").textContent).toBe("1");
  act(() => host.undo());
  await waitFor(() => expect(screen.getByTestId("left").textContent).toBe("2"));
});

it("asks only for what no photo of the event has", async () => {
  const dated = [photo("a1", { captureDateRaw: "1974:07:12 12:00:00" }), ...album.slice(1)];
  const located = dated.map((item) =>
    item.filePath === path("b3") ? { ...item, city: "Percé" } : item,
  );
  open(located, keys);
  await screen.findByText(fill(t.keyPhotoPlaceReason, { count: 3 }));
  expect(when()).toBeNull();
  expect(where()).not.toBeNull();
  fireEvent.click(screen.getByText(t.keyPhotoUnknown));
  await screen.findByText(fill(t.keyPhotoDateReason, { count: 2 }));
  expect(when()).not.toBeNull();
  expect(where()).toBeNull();
});

it("never asks again about an event that nobody knows", async () => {
  const { sent } = open(album, keys);
  await screen.findByTestId("key-photos");
  fireEvent.click(screen.getByText(t.keyPhotoUnknown));
  await waitFor(() => expect(shownPhoto()).toBe("b1.jpg"));
  fireEvent.click(screen.getByText(t.keyPhotoUnknown));
  await waitFor(() => expect(screen.queryByTestId("key-photos")).toBeNull());
  expect(sent).toEqual([
    ["dismiss", [`key_photo:${path("a2")}`]],
    ["dismiss", [`key_photo:${path("b1")}`]],
  ]);
});

it("keeps the event open after the last answer, even when nothing else is missing", async () => {
  const located = church.map((name) => photo(name, name === "b2" ? { city: "Percé" } : {}));
  open(located, [keys[1]]);
  await screen.findByText(fill(t.keyPhotoDateReason, { count: 2 }));
  typeDate("1974");
  fireEvent.click(screen.getByText(t.keyPhotoSave));
  const dialog = within(await screen.findByTestId("same-event-dialog"));
  expect(screen.getByTestId("left").textContent).toBe("0");
  fireEvent.click(dialog.getByText(t.sameEventRefuse));
  await waitFor(() => expect(screen.queryByTestId("key-photos")).toBeNull());
});
