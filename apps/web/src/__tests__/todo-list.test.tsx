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
import { afterEach, describe, expect, it } from "vitest";
import { FolderOverview } from "../components/FolderOverview";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { useTodoProgress } from "../hooks/useTodoProgress";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { MediaMetadataPatchDTO } from "../types/domain";
import { firstRows, orderRows, type TodoRowID } from "../utils/todoRows";
import { openArchive, type Archive } from "./archive";
import { openTodoRow } from "./openTodoRow";

const t = getCatalog("fr");

let archive: Archive;

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  await archive?.close();
});

const NONE: Record<TodoRowID, number> = {
  impossibleDate: 0,
  printedDates: 0,
  keyPhotos: 0,
  sameEvents: 0,
  faces: 0,
  births: 0,
  suggestions: 0,
  retouches: 0,
};

describe("the order of the rows", () => {
  it("starts with mistakes, then with the answer that serves the most photos", () => {
    const counts = {
      impossibleDate: 1,
      printedDates: 12,
      keyPhotos: 30,
      sameEvents: 40,
      faces: 25,
      births: 3,
      suggestions: 300,
      retouches: 500,
    };
    const order = orderRows(counts);
    expect(order).toEqual([
      "impossibleDate",
      "sameEvents",
      "keyPhotos",
      "faces",
      "printedDates",
      "births",
      "suggestions",
      "retouches",
    ]);
    // Five rows, and the birth years.
    expect(firstRows(order)).toEqual(order.slice(0, 6));
    expect(orderRows(NONE)).toEqual([]);
  });

  it("does not move while the person works", () => {
    const kept: TodoRowID[] = ["sameEvents", "faces", "suggestions"];
    // The events are done, the faces have more photos than before, and an old date was found.
    const counts = { ...NONE, impossibleDate: 2, faces: 1, printedDates: 90, suggestions: 8 };
    expect(orderRows(counts, kept)).toEqual([
      "faces",
      "suggestions",
      "impossibleDate",
      "printedDates",
    ]);
    // An undo brings a row back to its place.
    expect(orderRows({ ...counts, sameEvents: 4 }, kept)[0]).toBe("sameEvents");
  });

  it("keeps the birth years in sight", () => {
    const order: TodoRowID[] = [
      "impossibleDate",
      "sameEvents",
      "faces",
      "printedDates",
      "suggestions",
      "births",
      "retouches",
    ];
    expect(firstRows(order)).toEqual(order.slice(0, 6));
  });
});

it("opens one row at a time, and starts again in another folder", () => {
  const order: TodoRowID[] = ["sameEvents", "faces"];
  const { result, rerender } = renderHook(({ scope }) => useTodoProgress(scope), {
    initialProps: { scope: "a" },
  });
  act(() => result.current.toggle("sameEvents", order));
  act(() => result.current.toggle("faces", order));
  expect(result.current).toMatchObject({ openID: "faces", kept: order });
  act(() => result.current.toggle("faces", order));
  expect(result.current.openID).toBeNull();
  rerender({ scope: "b" });
  expect(result.current).toMatchObject({ openID: null, kept: [], showsAll: false });
});

const complete: MediaMetadataPatchDTO = {
  people: ["Rose"],
  city: "Percé",
  caption: "Au bord de l'eau.",
  exifDateString: "1990:01:01 12:00:00",
};

/** Real photos with these details. Rose was born in 1960. */
async function open(photos: Record<string, MediaMetadataPatchDTO>) {
  archive = await openArchive(Object.keys(photos));
  await archive.call("setGlobalPause", { paused: true });
  await archive.call("setBirthYear", { name: "Rose", year: 1960 });
  for (const [file, patch] of Object.entries(photos)) await archive.write(file, patch);
}

/** Gives back what goes wrong. */
async function renderOverview() {
  const errors: string[] = [];
  const { rules, birthYears, deathYears } = await archive.call("getSnapshot", {});
  render(
    <FolderOverview
      rule={rules[0]}
      albums={[]}
      lives={{ birthYears, deathYears }}
      selectedSubfolderPath={null}
      viewMode="gallery"
      language="fr"
      t={t}
      onQuickLook={() => {}}
      onOpenStudio={() => {}}
      runCommand={async () => null}
      onStatusNotice={() => {}}
      onError={(message) => errors.push(message)}
    />,
  );
  return errors;
}

describe("the overview of a folder", () => {
  it("says when there is nothing to do", async () => {
    await open({ "a.jpg": complete });
    const errors = await renderOverview();
    await screen.findByText(t.todoNothing);
    const card = screen.getByTestId("stat-missingStory") as HTMLButtonElement;
    expect(within(card).getByText("100%")).toBeTruthy();
    expect(card.disabled).toBe(true);
    expect(errors).toEqual([]);
  });

  it("shows the photos where something is missing from the summary", async () => {
    await open({ "a.jpg": complete, "b.jpg": { ...complete, caption: null } });
    const errors = await renderOverview();
    const card = await screen.findByTestId("stat-missingStory");
    await within(card).findByText("50%");
    fireEvent.click(within(card).getByText(`${t.todoMissingStory} : 1`));
    const studio = within(await screen.findByTestId("overview-drilldown-studio"));
    await studio.findAllByAltText("b.jpg");
    expect(studio.queryAllByAltText("a.jpg")).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("opens the tool of a row under it, and keeps it open after a look at some photos", async () => {
    await open({ "a.jpg": { ...complete, city: null } });
    await archive.saveAnalysis("a.jpg", { rotationDeg: 90 });
    const errors = await renderOverview();
    const row = await screen.findByTestId("todo-row-retouches");
    within(row).getByText(fill(t.todoRetouchesDetail, { count: 1 }));
    expect(screen.queryByTestId("retouches")).toBeNull();
    await openTodoRow("retouches");
    within(row).getByTestId("ai-queue-rotate-90-btn");

    fireEvent.click(screen.getByTestId("stat-missingPlace"));
    fireEvent.click(await screen.findByText(t.overviewBackToSummary));
    await screen.findByTestId("retouches");
    await openTodoRow("retouches");
    expect(screen.queryByTestId("retouches")).toBeNull();
    expect(errors).toEqual([]);
  });

  it("can look for more faces", async () => {
    await open({ "a.jpg": complete });
    const analyzed = async () => (await archive.call("getAIIndexStats", {})).indexedPhotoCount;
    const errors = await renderOverview();
    const button = (await screen.findByText(t.overviewFindFaces)) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    // Opening a folder only reads what is already known.
    expect(await analyzed()).toBe(0);
    fireEvent.click(button);
    await waitFor(async () => expect(await analyzed()).toBe(1), { timeout: 20_000 });
    expect(errors).toEqual([]);
  }, 30_000);
});
