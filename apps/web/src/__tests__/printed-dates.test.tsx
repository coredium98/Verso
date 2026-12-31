import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { openTodoRow } from "./openTodoRow";
import { FolderOverview } from "../components/FolderOverview";
import { DateCard } from "../components/studio/DateCard";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import type { PhotoDraft } from "../hooks/usePhotoDraft";
import { usePhotoSuggestions } from "../hooks/usePhotoSuggestions";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type {
  AppSnapshot,
  FolderRuleDTO,
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  PhotoScanInsightDTO,
  PrintedDatesFolderDTO,
} from "../types/domain";

const t = getCatalog("fr");
const path = (filename: string) => `/archive/Boîte/${filename}`;

function photo(filename: string): MediaMetadataDTO {
  return {
    filePath: path(filename),
    filename,
    mediaKind: "photo",
    relativeFolder: "Boîte",
    fileSizeBytes: 1,
    modifiedAtUnixMs: 1,
    isCloudEvicted: false,
    metadataLoaded: true,
  };
}

function insight(filename: string, suggestedDateISO: string, more = {}): PhotoScanInsightDTO {
  return {
    filePath: path(filename),
    suggestedDateISO,
    suggestedDateRaw: "30 7 '95",
    suggestedRotationDeg: 0,
    sceneTags: [],
    ...more,
  };
}

const box: PrintedDatesFolderDTO = {
  folderPath: "/archive/Boîte",
  relativeFolder: "Boîte",
  trust: null,
  order: "dayFirst",
  asksOrder: false,
  photoCount: 4,
  days: [
    {
      datesISO: ["2005-07-31"],
      printed: ["31 7 '05"],
      filePaths: [path("4.jpg")],
      doubts: [{ kind: "alone" }, { kind: "afterDeath", name: "Paul", year: 1999 }],
    },
    {
      datesISO: ["1995-07-30"],
      printed: ["30 7 '95", "'95 7 30"],
      filePaths: [path("1.jpg"), path("2.jpg"), path("3.jpg")],
      doubts: [],
    },
  ],
};

afterEach(() => {
  cleanup();
  clearAllMediaScopeCaches();
  delete window.webkit;
});

/** The overview of a box, on a host that keeps the answers and the dates. */
function open(folder: PrintedDatesFolderDTO, photos = ["1.jpg", "2.jpg", "3.jpg", "4.jpg"]) {
  const sent: Array<[string, unknown]> = [];
  const notices: string[] = [];
  const host = { folder, items: photos.map(photo) };
  const isDated = (filePath: string) =>
    host.items.some((item) => item.filePath === filePath && item.captureDateRaw);
  const answers: Record<string, (payload: never) => unknown> = {
    listFolderMedia: () => host.items,
    findEvents: () => ({ groups: [], unclearFolders: [], keyPhotos: [] }),
    analyzeFolderPeople: () => ({ knownSuggestions: [], unknownClusters: [] }),
    dismissAISuggestions: () => ({ dismissedCount: 1 }),
    analyzeFolderScans: () => ({
      insights:
        host.folder.trust === "no"
          ? {}
          : Object.fromEntries(
              host.folder.days.flatMap(({ datesISO: [first, other], filePaths }) =>
                filePaths.map((filePath) => [
                  filePath,
                  { ...insight("", first, { otherDateISO: other }), filePath },
                ]),
              ),
            ),
      duplicateGroups: [],
      dismissedKeys: [],
    }),
    findBirthYears: () => ({ people: [], unknown: [], canAsk: false }),
    findPrintedDates: () => {
      const days = host.folder.days
        .map((day) => ({ ...day, filePaths: day.filePaths.filter((file) => !isDated(file)) }))
        .filter(({ filePaths }) => filePaths.length > 0);
      if (days.length === 0) return [];
      return [{ ...host.folder, days: host.folder.trust === "no" ? [] : days }];
    },
    applyMetadataBatch: ({
      filePaths,
      patch,
    }: {
      filePaths: string[];
      patch: MediaMetadataPatchDTO;
    }) => {
      host.items = host.items.map((item) =>
        filePaths.includes(item.filePath)
          ? { ...item, captureDateRaw: patch.exifDateString }
          : item,
      );
      const updatedItems = host.items.filter(({ filePath }) => filePaths.includes(filePath));
      return {
        updatedCount: filePaths.length,
        failedCount: 0,
        canUndoMetadata: true,
        updatedItems,
      };
    },
  };
  window.webkit = {
    messageHandlers: {
      verso: {
        postMessage: async (raw: unknown) => {
          const { command, payload } = raw as { command: string; payload: never };
          if (command === "applyMetadataBatch" || command === "dismissAISuggestions") {
            sent.push([command, payload]);
          }
          return JSON.stringify({ ok: true, data: answers[command]?.(payload) });
        },
      },
    },
  };
  render(
    <FolderOverview
      rule={{ id: "rule", folderName: "Archive" } as FolderRuleDTO}
      albums={[]}
      lives={{ births: {}, deaths: {} } as never}
      selectedSubfolderPath={null}
      language="fr"
      t={t}
      onQuickLook={() => {}}
      onOpenStudio={() => {}}
      runCommand={async (command, payload) => {
        sent.push([command, payload]);
        const { trust, order } = payload as unknown as PrintedDatesFolderDTO;
        host.folder = { ...host.folder, trust, order: order ?? host.folder.order };
        if (order && host.folder.asksOrder) {
          const days = host.folder.days.map((day) => ({
            ...day,
            datesISO: [day.datesISO[order === "dayFirst" ? 0 : 1] ?? day.datesISO[0]],
            doubts: [],
          }));
          host.folder = { ...host.folder, days };
        }
        return { lastError: null } as AppSnapshot;
      }}
      onStatusNotice={(notice) => notices.push(notice)}
      onError={(message) => notices.push(message)}
    />,
  );
  return { sent, notices };
}

const dialogOf = async () => within(await screen.findByTestId("printed-dates-dialog"));
const section = () => screen.queryByTestId("printed-dates-section");
const choice = (trust: string | null, order: string | null = null) => [
  "setPrintedDatesChoice",
  { folderPath: "/archive/Boîte", trust, order },
];

describe("the printed dates of a folder", () => {
  it("dates the photos of a whole roll in one action, without the strange dates", async () => {
    const { sent, notices } = open(box);
    await openTodoRow("printedDates");
    fireEvent.click(await screen.findByText(t.printedDatesYes));
    const dialog = await dialogOf();
    const days = dialog.getAllByRole("region");
    expect(days.map((day) => day.getAttribute("aria-label"))).toEqual([
      "31 juillet 2005",
      "30 juillet 1995",
    ]);
    within(days[0]).getByText(t.printedDateAlone);
    within(days[0]).getByText(fill(t.dateAfterDeath, { name: "Paul", year: 1999 }));
    within(days[1]).getByText(/« 30 7 '95 », « '95 7 30 »/);
    const checks = dialog.getAllByRole<HTMLInputElement>("checkbox");
    expect(checks.map(({ checked }) => checked)).toEqual([false, true]);

    fireEvent.click(dialog.getByLabelText("2.jpg"));
    expect(checks[1].indeterminate).toBe(true);
    fireEvent.click(dialog.getByText(fill(t.printedDatesConfirm, { count: 2 })));
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[0][1]).toMatchObject({
      filePaths: [path("1.jpg"), path("3.jpg")],
      patch: { exifDateString: "1995:07:30 12:00:00", iptcDateString: "19950730" },
    });
    expect(sent[1]).toEqual(choice("yes"));
    await expect.poll(() => notices).toContain(fill(t.printedDatesDoneNotice, { count: 2 }));

    // What was left out can still be seen, or refused.
    await screen.findByText(t.printedDatesOpen);
    fireEvent.click(
      within(screen.getByTestId("printed-dates-section")).getByText(t.suggestionDismissAction),
    );
    await expect.poll(section).toBeNull();
    await expect
      .poll(() => sent[2])
      .toEqual([
        "dismissAISuggestions",
        { keys: [`ocr_date:${path("2.jpg")}`, `ocr_date:${path("4.jpg")}`] },
      ]);
  });

  it("proposes the dates only with their folder until the person answers", async () => {
    const { sent } = open(box);
    await openTodoRow("printedDates");
    await screen.findByText(t.printedDatesYes);
    expect(screen.queryByTestId("todo-row-suggestions")).toBeNull();

    fireEvent.click(screen.getByText(t.printedDatesNo));
    await screen.findByText(fill(t.printedDatesHidden, { folder: "Boîte", count: 4 }));
    expect(screen.queryByTestId("todo-row-printedDates")).toBeNull();
    expect(screen.queryByTestId("todo-row-suggestions")).toBeNull();
    fireEvent.click(screen.getByText(t.printedDatesChange));
    await screen.findByText(t.printedDatesYes);
    expect(sent).toEqual([choice("no"), choice(null)]);
  });

  it("proposes each photo alone when the person asks for it", async () => {
    open(box);
    await openTodoRow("printedDates");
    fireEvent.click(await screen.findByText(t.printedDatesOneByOne));
    await openTodoRow("suggestions");
    const bucket = within(await screen.findByTestId("ai-queue-events-bucket"));
    expect(bucket.getAllByText(fill(t.aiQueueApplyBatchButton, { count: 1 }))).toHaveLength(4);
    // One click for everything would not be one by one.
    expect(screen.queryByTestId("ai-queue-approve-all-safe-btn")).toBeNull();
  });

  const unclear = {
    datesISO: ["1994-07-05", "1994-05-07"],
    printed: ["5 7 94"],
    filePaths: [path("1.jpg"), path("2.jpg")],
    doubts: [{ kind: "twoReadings" as const }],
  };

  it("asks once how to read the dates of a camera", async () => {
    const { sent } = open({ ...box, order: "unknown", asksOrder: true, days: [unclear] });
    await openTodoRow("printedDates");
    fireEvent.click(await screen.findByText(t.printedDatesYes));
    let dialog = await dialogOf();
    const none = dialog.getByText<HTMLButtonElement>(fill(t.printedDatesConfirm, { count: 0 }));
    expect(none.disabled).toBe(true);
    fireEvent.click(dialog.getByText("7 mai 1994"));
    await expect.poll(() => sent).toEqual([choice(null, "monthFirst")]);
    await screen.findByText(fill(t.printedDatesConfirm, { count: 2 }));
    dialog = await dialogOf();
    fireEvent.click(dialog.getByText(fill(t.printedDatesConfirm, { count: 2 })));
    await expect.poll(() => sent.length).toBe(3);
    expect(sent[1][1]).toMatchObject({ patch: { exifDateString: "1994:05:07 12:00:00" } });
    // The answer about the order stays.
    expect(sent[2]).toEqual(choice("yes", "monthFirst"));
  });

  it("asks for each unclear date when two cameras print in two ways", async () => {
    const { sent } = open({ ...box, order: "mixed", days: [unclear, box.days[1]] });
    await openTodoRow("printedDates");
    fireEvent.click(await screen.findByText(t.printedDatesYes));
    const dialog = await dialogOf();
    const [first] = dialog.getAllByRole("region");
    expect(within(first).getByRole<HTMLInputElement>("checkbox").disabled).toBe(true);
    fireEvent.click(within(first).getByText("5 juillet 1994"));
    expect(within(first).getByRole<HTMLInputElement>("checkbox").checked).toBe(true);
    fireEvent.click(dialog.getByText(/^Dater/));
    await expect.poll(() => sent.length).toBe(3);
    expect(sent[0][1]).toMatchObject({ patch: { exifDateString: "1994:07:05 12:00:00" } });
  });
});

it("shows both readings of an unclear date on one photo", () => {
  const dates: string[] = [];
  const items = [photo("1.jpg")];
  const insights = {
    [path("1.jpg")]: insight("1.jpg", "1994-07-05", { otherDateISO: "1994-05-07" }),
  };
  function Card() {
    const suggestions = usePhotoSuggestions({
      selectedItems: items,
      folderItems: items,
      insights,
      dismissedKeys: new Set(),
      language: "fr",
    });
    const draft = { date: "", setDate: (date: string) => dates.push(date), parsedDate: null };
    return (
      <DateCard
        draft={draft as unknown as PhotoDraft}
        suggestions={suggestions}
        dateEstimate={{ estimate: null, setLifeYear: async () => {} } as never}
        problem={null}
        isMissing
        language="fr"
        t={t}
        onDismissScan={() => {}}
        onDismiss={() => {}}
        onOpen={() => {}}
        onError={() => {}}
      />
    );
  }
  render(<Card />);
  fireEvent.click(screen.getByText("5 juillet 1994"));
  fireEvent.click(screen.getByText("7 mai 1994"));
  expect(dates).toEqual(["1994-07-05", "1994-05-07"]);
});
