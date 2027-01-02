import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { versoBridge } from "../bridge/client";
import { FolderOverview } from "../components/FolderOverview";
import { DateCard } from "../components/studio/DateCard";
import { clearAllMediaScopeCaches, followFiles } from "../hooks/useFolderMediaStore";
import type { RunCommand } from "../hooks/usePhotoFiles";
import type { PhotoDraft } from "../hooks/usePhotoDraft";
import { usePhotoSuggestions } from "../hooks/usePhotoSuggestions";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { AppSnapshot } from "../types/domain";
import { openArchive, type Archive } from "./archive";
import { findTodo } from "./findTodo";
import { openTodoRow } from "./openTodoRow";

const t = getCatalog("fr");

let archive: Archive;

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  await archive?.close();
});

/** Real photos in one box, with what the camera printed on each of them. */
async function openBox(printed: Record<string, string>) {
  const names = Object.keys(printed);
  archive = await openArchive(names.map((name) => `Boîte/${name}`));
  await archive.call("setGlobalPause", { paused: true });
  for (const name of names) {
    await archive.saveAnalysis(`Boîte/${name}`, { ocrDateRaw: printed[name] });
  }
}

const runCommand: RunCommand = async (command, payload) => {
  const next = (await versoBridge.invoke(command, payload)) as AppSnapshot;
  followFiles(next);
  return next;
};

/** Gives back what the window tells the person. */
async function renderOverview() {
  const notices: string[] = [];
  const { rules, birthYears, deathYears } = await archive.call("getSnapshot", {});
  render(
    <FolderOverview
      rule={rules[0]}
      albums={[]}
      lives={{ birthYears, deathYears }}
      selectedSubfolderPath={null}
      language="fr"
      t={t}
      onQuickLook={() => {}}
      runCommand={runCommand}
      onStatusNotice={(notice) => notices.push(notice)}
      onError={(message) => notices.push(message)}
    />,
  );
  return notices;
}

/** The dates that the engine still proposes, folder by folder. */
const waiting = async () => {
  const { printedDates, answeredPrintedDates } = await findTodo(archive);
  return [...printedDates, ...answeredPrintedDates];
};

/** The date of each photo, on the disk. */
const datesOf = (...names: string[]) =>
  Promise.all(
    names.map(async (name) => (await archive.photo(`Boîte/${name}`)).captureDateRaw ?? null),
  );

const dialogOf = async () => within(await screen.findByTestId("printed-dates-dialog"));
const section = () => screen.queryByTestId("printed-dates-section");
const chosen = (region: HTMLElement) => within(region).getByRole<HTMLInputElement>("checkbox");

/**
 * Clicks as soon as the button can be used. The check and the click are one step: a new reading of
 * the folder can disable the button again for a moment.
 */
const click = (button: HTMLElement) =>
  waitFor(() => {
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);
  });

/** One film of July 1995, and one photo with a strange date. */
const film = {
  "1.jpg": "30 7 '95",
  "2.jpg": "'95 7 30",
  "3.jpg": "30 7 '95",
  "4.jpg": "31 7 '05",
};

describe("the printed dates of a folder", () => {
  it("dates the photos of a whole roll in one action, without the strange dates", async () => {
    await openBox(film);
    await archive.write("Boîte/4.jpg", { people: ["Paul"] });
    await archive.call("setDeathYear", { name: "Paul", year: 1999 });
    const notices = await renderOverview();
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
    expect(days.map((day) => chosen(day).checked)).toEqual([false, true]);

    fireEvent.click(dialog.getByLabelText("2.jpg"));
    expect(chosen(days[1]).indeterminate).toBe(true);
    await click(dialog.getByText(fill(t.printedDatesConfirm, { count: 2 })));
    await waitFor(() => expect(notices).toContain(fill(t.printedDatesDoneNotice, { count: 2 })));
    const day = "1995:07:30 12:00:00";
    expect(await datesOf("1.jpg", "2.jpg", "3.jpg", "4.jpg")).toEqual([day, null, day, null]);

    // What was left out can still be seen, or refused.
    await screen.findByText(t.printedDatesOpen);
    expect(await waiting()).toMatchObject([{ trust: "yes", photoCount: 2 }]);
    const card = within(screen.getByTestId("printed-dates-section"));
    await click(card.getByText(t.suggestionDismissAction));
    await waitFor(() => expect(section()).toBeNull());
    await waitFor(async () => expect(await waiting()).toEqual([]));
    expect(await datesOf("2.jpg", "4.jpg")).toEqual([null, null]);
  });

  it("proposes the dates only with their folder until the person answers", async () => {
    await openBox(film);
    await renderOverview();
    await openTodoRow("printedDates");
    await screen.findByText(t.printedDatesYes);
    expect(screen.queryByTestId("todo-row-suggestions")).toBeNull();

    fireEvent.click(screen.getByText(t.printedDatesNo));
    await screen.findByText(fill(t.printedDatesHidden, { folder: "Boîte", count: 4 }));
    expect(await waiting()).toMatchObject([{ trust: "no", days: [] }]);
    expect(screen.queryByTestId("todo-row-printedDates")).toBeNull();
    expect(screen.queryByTestId("todo-row-suggestions")).toBeNull();

    await click(screen.getByText(t.printedDatesChange));
    await screen.findByText(t.printedDatesYes);
    expect(await waiting()).toMatchObject([{ trust: null, photoCount: 4 }]);
  });

  it("proposes each photo alone when the person asks for it", async () => {
    await openBox(film);
    await renderOverview();
    await openTodoRow("printedDates");
    fireEvent.click(await screen.findByText(t.printedDatesOneByOne));
    await openTodoRow("suggestions");
    const bucket = within(await screen.findByTestId("ai-queue-events-bucket"));
    expect(bucket.getAllByText(fill(t.aiQueueApplyBatchButton, { count: 1 }))).toHaveLength(4);
    // One click for everything would not be one by one.
    expect(screen.queryByTestId("ai-queue-approve-all-safe-btn")).toBeNull();
    expect(await waiting()).toMatchObject([{ trust: "oneByOne" }]);
  });

  it("asks once how to read the dates of a camera", async () => {
    await openBox({ "1.jpg": "5 7 94", "2.jpg": "5 7 94", "3.jpg": "5 7 94" });
    await renderOverview();
    await openTodoRow("printedDates");
    fireEvent.click(await screen.findByText(t.printedDatesYes));
    let dialog = await dialogOf();
    const none = dialog.getByText<HTMLButtonElement>(fill(t.printedDatesConfirm, { count: 0 }));
    expect(none.disabled).toBe(true);
    fireEvent.click(dialog.getByText("7 mai 1994"));
    await screen.findByText(fill(t.printedDatesConfirm, { count: 3 }));
    expect(await waiting()).toMatchObject([{ trust: null, order: "monthFirst" }]);

    dialog = await dialogOf();
    // One photo waits, to see what the engine kept.
    await click(dialog.getByLabelText("3.jpg"));
    await click(dialog.getByText(fill(t.printedDatesConfirm, { count: 2 })));
    await screen.findByText(t.printedDatesOpen);
    const day = "1994:05:07 12:00:00";
    expect(await datesOf("1.jpg", "2.jpg", "3.jpg")).toEqual([day, day, null]);
    // The answer about the order stays.
    expect(await waiting()).toMatchObject([{ trust: "yes", order: "monthFirst" }]);
  });

  it("remembers the photos left out when the list is read again", async () => {
    // Only the last date can be read in two ways.
    await openBox({ "1.jpg": "7 7 94", "2.jpg": "7 7 94", "3.jpg": "5 7 94" });
    await renderOverview();
    await openTodoRow("printedDates");
    fireEvent.click(await screen.findByText(t.printedDatesYes));
    const dialog = await dialogOf();
    await click(dialog.getByLabelText("2.jpg"));
    fireEvent.click(dialog.getByText("7 mai 1994"));
    await screen.findByText(fill(t.printedDatesConfirm, { count: 2 }));
    expect((await dialogOf()).getByLabelText("2.jpg").getAttribute("aria-pressed")).toBe("false");
  });

  it("asks for each unclear date when two cameras print in two ways", async () => {
    await openBox({ "1.jpg": "5 7 94", "2.jpg": "23 5 94", "3.jpg": "5 23 94" });
    await renderOverview();
    await openTodoRow("printedDates");
    fireEvent.click(await screen.findByText(t.printedDatesYes));
    const dialog = await dialogOf();
    const [unclear] = dialog.getAllByRole("region");
    expect(chosen(unclear).disabled).toBe(true);
    fireEvent.click(within(unclear).getByText("5 juillet 1994"));
    expect(chosen(unclear).checked).toBe(true);
    await click(dialog.getByText(fill(t.printedDatesConfirm, { count: 3 })));
    const other = "1994:05:23 12:00:00";
    await waitFor(async () =>
      expect(await datesOf("1.jpg", "2.jpg", "3.jpg")).toEqual([
        "1994:07:05 12:00:00",
        other,
        other,
      ]),
    );
  });
});

const NOTHING_REFUSED = new Set<string>();
const NO_LIVES = { birthYears: {}, deathYears: {} };

it("shows both readings of an unclear date on one photo", async () => {
  await openBox({ "1.jpg": "5 7 94" });
  const items = [await archive.photo("Boîte/1.jpg")];
  const dates: string[] = [];
  function Card() {
    const suggestions = usePhotoSuggestions({
      ruleID: archive.ruleID,
      relativeSubfolderPath: null,
      selectedItems: items,
      items,
      dismissedKeys: NOTHING_REFUSED,
      lives: NO_LIVES,
    });
    const draft = { date: "", setDate: (date: string) => dates.push(date), typedDate: null };
    return (
      <DateCard
        draft={draft as unknown as PhotoDraft}
        suggestions={suggestions}
        dateEstimate={{ estimate: null, setLifeYear: async () => {} } as never}
        isMissing
        language="fr"
        t={t}
        onDismiss={() => {}}
        onOpen={() => {}}
        onError={() => {}}
      />
    );
  }
  render(<Card />);
  fireEvent.click(await screen.findByText("5 juillet 1994"));
  fireEvent.click(screen.getByText("7 mai 1994"));
  expect(dates).toEqual(["1994-07-05", "1994-05-07"]);
});
