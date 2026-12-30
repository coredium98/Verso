import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SameEvents } from "../components/SameEvents";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { AppSnapshot, EventsDTO, MediaMetadataDTO } from "../types/domain";
import { eventName, sharedDetails } from "../utils/sharedDetails";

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

describe("what the photos of an event share", () => {
  it("prefers an exact day to a vague one, and the most common place", () => {
    const photos = [
      photo("1.jpg", { captureDateRaw: "1974:07:01 12:00:00", city: "Percé" }),
      photo("2.jpg", { captureDateRaw: "1974:07:01 12:00:00", city: "Gaspé" }),
      photo("3.jpg", { captureDateRaw: "1974:07:12 15:20:00", city: "Percé" }),
      photo("4.jpg"),
    ];
    const shared = sharedDetails(photos, "fr");
    expect(shared.date).toMatchObject({
      label: "12 juillet 1974",
      patch: { exifDateString: "1974:07:12 12:00:00" },
      filePaths: ["/archive/Boîte/4.jpg"],
    });
    expect(shared.place).toMatchObject({ patch: { city: "Percé" } });
    expect(eventName(photos, shared)).toBe("Percé, 12 juillet 1974");
    // Only the month is known: the photos must not receive a made-up day.
    const vague = sharedDetails(photos.slice(0, 2), "fr").date;
    expect(vague?.label).toBe("Juillet 1974");
    expect(vague?.patch.exifDateString).toBe("1974:07:01 12:00:00");
  });

  it("has nothing to give without a date or a place", () => {
    const photos = [photo("1.jpg"), photo("2.jpg")];
    expect(sharedDetails(photos, "fr")).toEqual({ date: null, place: null });
    expect(eventName(photos, { date: null, place: null })).toBe("Boîte");
  });
});

function open(photos: MediaMetadataDTO[], found: Partial<EventsDTO> = {}) {
  const sent: Array<[string, unknown]> = [];
  window.webkit = {
    messageHandlers: {
      verso: {
        postMessage: async (raw: unknown) => {
          const { command, payload } = raw as { command: string; payload: unknown };
          if (command !== "findEvents") sent.push([command, payload]);
          const answers: Record<string, unknown> = {
            findEvents: {
              groups: [
                {
                  groupID: "event-1",
                  filePaths: photos.map(({ filePath }) => filePath),
                  clues: ["scene", "clothes"],
                },
              ],
              unclearFolders: [],
              ...found,
            },
            applyMetadataBatch: { updatedCount: 1, failedCount: 0, canUndoMetadata: true },
            dismissAISuggestions: { dismissedCount: 3 },
          };
          return JSON.stringify({ ok: true, data: answers[command] });
        },
      },
    },
  };
  const notices: string[] = [];
  render(
    <SameEvents
      ruleID="rule"
      relativeSubfolderPath={null}
      items={photos}
      streamingMetadata={false}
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
    />,
  );
  return { sent, notices };
}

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
  const name = dialog.getByLabelText(t.albumNameLabel);
  expect((name as HTMLInputElement).value).toBe("12 juillet 1974");
  fireEvent.change(name, { target: { value: " Au lac " } });
  fireEvent.click(dialog.getByText(fill(t.sameEventConfirm, { count: 3 })));

  const path = (filename: string) => `/archive/Boîte/${filename}`;
  await expect
    .poll(() => sent.map(([command]) => command))
    .toEqual(["applyMetadataBatch", "createAlbum", "dismissAISuggestions"]);
  expect(sent[1][1]).toEqual({ name: "Au lac", filePaths: ["1.jpg", "2.jpg", "4.jpg"].map(path) });
  expect(sent[0][1]).toMatchObject({
    filePaths: ["2.jpg", "4.jpg"].map(path),
    patch: { exifDateString: "1974:07:12 12:00:00" },
  });
  // The photo that was taken out can still belong to another event.
  expect(sent[2][1]).toEqual({
    keys: ["1.jpg", "2.jpg", "4.jpg"].map((file) => `event:${path(file)}`),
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
      ["dismissAISuggestions", { keys: album.map(({ filePath }) => `event:${filePath}`) }],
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
  open(album, { unclearFolders: ["A", "B", "C", "D", "E"] });
  const others = fill(t.sameEventsOtherFolders, { count: 2 });
  await screen.findByText(fill(t.sameEventsUnclear, { folders: `A, B, C, ${others}` }));
  screen.getByText(t.sameEventsSubtitle);
});
