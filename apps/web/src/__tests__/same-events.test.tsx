import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SameEvents, UnclearFolders } from "../components/SameEvents";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import { useSameEvents } from "../hooks/useSameEvents";
import type {
  AppSnapshot,
  EventsDTO,
  MediaMetadataDTO,
  PlaceChoiceDTO,
  SharedPlaceDTO,
} from "../types/domain";
import { hasPhotoPlace } from "../utils/photoFields";
import { eventName, sharedDate } from "../utils/sharedDetails";

const t = getCatalog("fr");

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

afterEach(() => {
  cleanup();
  delete window.webkit;
});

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

interface Shown {
  photos: MediaMetadataDTO[];
  sent: Array<[string, unknown]>;
  notices: string[];
}

function Section({ photos, sent, notices }: Shown) {
  const [dismissedKeys, setDismissedKeys] = useState(new Set<string>());
  const found = useSameEvents({
    ruleID: "rule",
    relativeSubfolderPath: null,
    items: photos,
    streamingMetadata: false,
    dismissedKeys,
    dismiss: (keys) => {
      sent.push(["dismiss", keys]);
      setDismissedKeys((known) => new Set([...known, ...keys]));
    },
  });
  if (found.events.length === 0) return <UnclearFolders folders={found.unclearFolders} t={t} />;
  return (
    <SameEvents
      found={found}
      language="fr"
      t={t}
      runCommand={async (command, payload) => {
        sent.push([command, payload]);
        return { lastError: null } as AppSnapshot;
      }}
      onQuickLook={() => {}}
      onEdited={(_, notice) => notices.push(notice)}
      onStatusNotice={(notice) => notices.push(notice)}
      onError={(message) => notices.push(message)}
    />
  );
}

/** `choices` are the places that the core finds in the photos. */
function open(
  photos: MediaMetadataDTO[],
  found: Partial<EventsDTO> = {},
  { choices = [] as PlaceChoiceDTO[], isSure = true, isConfirmed = false } = {},
) {
  const sent: Array<[string, unknown]> = [];
  const placeOf = (filePaths: string[]): SharedPlaceDTO | null =>
    choices.length === 0
      ? null
      : {
          choices,
          isSure,
          missing: photos
            .filter((item) => !hasPhotoPlace(item) && filePaths.includes(item.filePath))
            .map(({ filePath }) => filePath),
        };
  window.webkit = {
    messageHandlers: {
      verso: {
        postMessage: async (raw: unknown) => {
          const { command, payload } = raw as { command: string; payload: unknown };
          if (!command.startsWith("find")) sent.push([command, payload]);
          const filePaths = photos.map(({ filePath }) => filePath);
          const group = {
            groupID: "event-1",
            filePaths,
            clues: isConfirmed ? [] : ["scene", "clothes"],
            isConfirmed,
            place: placeOf(filePaths),
          };
          const answers: Record<string, unknown> = {
            findEvents: { groups: [group], unclearFolders: [], keyPhotos: [], ...found },
            applyMetadataBatch: { updatedCount: 1, failedCount: 0, canUndoMetadata: true },
            answerEvent: null,
          };
          const data =
            command === "findSharedPlaces"
              ? (payload as { groups: string[][] }).groups.map(placeOf)
              : answers[command];
          return JSON.stringify({ ok: true, data });
        },
      },
    },
  };
  const notices: string[] = [];
  render(<Section photos={photos} sent={sent} notices={notices} />);
  return { sent, notices };
}

const path = (filename: string) => `/archive/Boîte/${filename}`;

const album = [
  photo("1.jpg", { captureDateRaw: "1974:07:12 15:20:00" }),
  photo("2.jpg"),
  photo("3.jpg"),
  photo("4.jpg"),
];

it("groups the photos that the person keeps", async () => {
  const { sent, notices } = open(album);
  await screen.findByText("4 photo(s) · Même décor, mêmes vêtements");
  fireEvent.click(screen.getByText(t.sameEventOpen));

  const dialog = within(await screen.findByTestId("same-event-dialog"));
  fireEvent.click(dialog.getByLabelText("3.jpg"));
  expect(dialog.getByLabelText("3.jpg").getAttribute("aria-pressed")).toBe("false");
  dialog.getByText(fill(t.sameEventDateOption, { value: "12 juillet 1974", count: 2 }));
  const confirm = dialog.getByText(fill(t.sameEventConfirm, { count: 3 }));
  await expect.poll(() => (confirm as HTMLButtonElement).disabled).toBe(false);
  const name = dialog.getByLabelText(t.albumNameLabel);
  expect((name as HTMLInputElement).value).toBe("12 juillet 1974");
  fireEvent.change(name, { target: { value: " Au lac " } });
  fireEvent.click(dialog.getByText(fill(t.sameEventConfirm, { count: 3 })));

  await expect
    .poll(() => sent.map(([command]) => command))
    .toEqual(["applyMetadataBatch", "createAlbum", "answerEvent"]);
  expect(sent[1][1]).toEqual({ name: "Au lac", filePaths: ["1.jpg", "2.jpg", "4.jpg"].map(path) });
  expect(sent[0][1]).toMatchObject({
    filePaths: ["2.jpg", "4.jpg"].map(path),
    patch: { exifDateString: "1974:07:12 12:00:00" },
  });
  // The photo that was taken out can still belong to another event.
  expect(sent[2][1]).toEqual({
    filePaths: ["1.jpg", "2.jpg", "4.jpg"].map(path),
    isSameEvent: true,
  });
  expect(notices.at(-1)).toBe(fill(t.sameEventDoneNotice, { album: "Au lac", count: 2 }));
  await expect.poll(() => screen.queryByTestId("same-events-section")).toBeNull();
});

it("never proposes again what the person refused", async () => {
  const { sent } = open(album);
  fireEvent.click(await screen.findByText(t.suggestionDismissAction));
  await expect
    .poll(() => sent)
    .toEqual([
      ["answerEvent", { filePaths: album.map(({ filePath }) => filePath), isSameEvent: false }],
    ]);
  expect(screen.queryByTestId("same-events-section")).toBeNull();
});

it("says why nothing is proposed when the order of the photos does not help", async () => {
  open(album, { groups: [], unclearFolders: ["Boîte", ""] });
  await screen.findByText(
    fill(t.sameEventsUnclear, { folders: `Boîte, ${t.sameEventsThisFolder}` }),
  );
  expect(screen.queryByText(t.sameEventsSubtitle)).toBeNull();
  expect(screen.queryByText(t.sameEventOpen)).toBeNull();
});

it("names a few folders and counts the others", async () => {
  open(album, { groups: [], unclearFolders: ["A", "B", "C", "D", "E"] });
  const others = fill(t.sameEventsOtherFolders, { count: 2 });
  await screen.findByText(fill(t.sameEventsUnclear, { folders: `A, B, C, ${others}` }));
});

describe("the place of an event", () => {
  const trip = [
    photo("1.jpg", { city: "Magog" }),
    photo("2.jpg", { city: "Percé" }),
    photo("3.jpg"),
    photo("4.jpg"),
  ];
  const openDialog = async (label: string) => {
    fireEvent.click(await screen.findByText(label));
    return within(await screen.findByTestId("same-event-dialog"));
  };
  const click = async (button: HTMLElement) => {
    await expect.poll(() => (button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);
  };
  const edits = (sent: Array<[string, unknown]>) =>
    sent.filter(([command]) => command === "applyMetadataBatch").map(([, edit]) => edit);

  it("chooses nothing when the photos have different places", async () => {
    const { sent } = open(
      trip,
      {},
      { choices: [place("Magog", 1), place("Percé", 1)], isSure: false },
    );
    const dialog = await openDialog(t.sameEventOpen);
    await dialog.findByText(t.sameEventPlacesDiffer);
    const none = dialog.getByLabelText(t.sameEventNoPlace) as HTMLInputElement;
    expect(none.checked).toBe(true);
    await click(dialog.getByText(fill(t.sameEventConfirm, { count: 4 })));
    await expect.poll(() => sent.at(-1)?.[0]).toBe("answerEvent");
    expect(edits(sent)).toEqual([]);
    // The confirmed event does not ask for a place again.
    expect(sent).toContainEqual([
      "dismiss",
      ["3.jpg", "4.jpg"].map((f) => `pred_place:${path(f)}`),
    ]);
  });

  it("gives the place that the person chose, only to the photos without one", async () => {
    const { sent } = open(
      trip,
      {},
      { choices: [place("Magog", 1), place("Percé", 1)], isSure: false },
    );
    const dialog = await openDialog(t.sameEventOpen);
    fireEvent.click(await dialog.findByLabelText("Percé · 1 photo(s)"));
    await click(dialog.getByText(fill(t.sameEventConfirm, { count: 4 })));
    await expect.poll(() => sent.at(-1)?.[0]).toBe("answerEvent");
    expect(edits(sent)).toMatchObject([
      { filePaths: ["3.jpg", "4.jpg"].map(path), patch: { city: "Percé" } },
    ]);
    expect(sent.map(([command]) => command)).not.toContain("dismiss");
  });

  it("proposes what a wide and a close place share, and leaves the closer one to the person", async () => {
    const choices = [place("Magog", 2), place("Magog", 1, "Chalet")];
    const { sent } = open(trip, {}, { choices });
    const dialog = await openDialog(t.sameEventOpen);
    const wide = (await dialog.findByLabelText("Magog · 2 photo(s)")) as HTMLInputElement;
    expect(wide.checked).toBe(true);
    dialog.getByLabelText("Chalet, Magog · 1 photo(s)");
    await click(dialog.getByText(fill(t.sameEventConfirm, { count: 4 })));
    await expect.poll(() => edits(sent)).toMatchObject([{ patch: { city: "Magog" } }]);
  });

  it("completes a confirmed event that got a place since", async () => {
    const { sent } = open(trip, {}, { choices: [place("Magog", 2)], isConfirmed: true });
    await screen.findByText(fill(t.sameEventConfirmed, { count: 2 }));
    const dialog = await openDialog(t.sameEventCompleteOpen);
    expect(dialog.queryByText(t.sameEventAlbumOption)).toBeNull();
    fireEvent.click(dialog.getByLabelText("4.jpg"));
    await click(dialog.getByText(t.sameEventCompleteConfirm));
    await expect
      .poll(() => sent.map(([command]) => command))
      .toEqual(["applyMetadataBatch", "dismiss"]);
    expect(edits(sent)).toMatchObject([{ filePaths: [path("3.jpg")], patch: { city: "Magog" } }]);
    expect(sent[1][1]).toEqual([`pred_place:${path("4.jpg")}`]);
    await expect.poll(() => screen.queryByTestId("same-events-section")).toBeNull();
  });
});
