import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FolderOverview } from "../components/FolderOverview";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { useTodoProgress } from "../hooks/useTodoProgress";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { FolderRuleDTO, MediaMetadataDTO } from "../types/domain";
import { firstRows, orderRows, type TodoRowID } from "../utils/todoRows";
import { openTodoRow } from "./openTodoRow";

const t = getCatalog("fr");

afterEach(() => {
  cleanup();
  clearAllMediaScopeCaches();
  delete window.webkit;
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

function photo(name: string, extra: Partial<MediaMetadataDTO> = {}): MediaMetadataDTO {
  return {
    filePath: `/archive/${name}`,
    filename: name,
    mediaKind: "photo",
    fileSizeBytes: 1000,
    modifiedAtUnixMs: 1,
    isCloudEvicted: false,
    metadataLoaded: true,
    ...extra,
  };
}

const complete = {
  people: ["Rose"],
  city: "Percé",
  caption: "Au bord de l'eau.",
  captureDateRaw: "1990:01:01 12:00:00",
};

function open(photos: MediaMetadataDTO[], insights: Record<string, unknown> = {}) {
  const analyses: unknown[] = [];
  const answers: Record<string, unknown> = {
    listFolderMedia: photos,
    analyzeFolderScans: { insights, duplicateGroups: [], dismissedKeys: [] },
    findEvents: { groups: [], unclearFolders: [], keyPhotos: [] },
    findBirthYears: { people: [], unknown: [], canAsk: false },
    findPrintedDates: [],
    findSharedPlaces: [],
    analyzeFolderPeople: { knownSuggestions: [], unknownClusters: [] },
  };
  window.webkit = {
    messageHandlers: {
      verso: {
        postMessage: async (raw: unknown) => {
          const { command, payload } = raw as { command: string; payload: unknown };
          if (command === "analyzeFolderPeople") analyses.push(payload);
          return JSON.stringify({ ok: true, data: answers[command] ?? null });
        },
      },
    },
  };
  render(
    <FolderOverview
      rule={{ id: "rule", folderName: "Archive" } as FolderRuleDTO}
      albums={[]}
      lives={{ birthYears: { rose: 1960 }, deathYears: {} }}
      selectedSubfolderPath={null}
      viewMode="gallery"
      language="fr"
      t={t}
      onQuickLook={() => {}}
      onOpenStudio={() => {}}
      runCommand={async () => null}
      onStatusNotice={() => {}}
      onError={() => {}}
    />,
  );
  return analyses;
}

describe("the overview of a folder", () => {
  it("says when there is nothing to do", async () => {
    open([photo("a.jpg", complete)]);
    await screen.findByText(t.todoNothing);
    const card = screen.getByTestId("stat-missingStory") as HTMLButtonElement;
    expect(within(card).getByText("100%")).toBeTruthy();
    expect(card.disabled).toBe(true);
  });

  it("shows the photos where something is missing from the summary", async () => {
    open([photo("a.jpg", complete), photo("b.jpg", { ...complete, caption: "" })]);
    const card = await screen.findByTestId("stat-missingStory");
    within(card).getByText("50%");
    fireEvent.click(within(card).getByText(`${t.todoMissingStory} : 1`));
    const studio = within(await screen.findByTestId("overview-drilldown-studio"));
    await studio.findAllByAltText("b.jpg");
    expect(studio.queryAllByAltText("a.jpg")).toEqual([]);
  });

  it("opens the tool of a row under it, and keeps it open after a look at some photos", async () => {
    const turned = photo("a.jpg", { ...complete, city: "" });
    open([turned], { [turned.filePath]: { suggestedRotationDeg: 90, sceneTags: [] } });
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
  });

  it("can look for more faces", async () => {
    const analyses = open([photo("a.jpg", complete)]);
    const button = (await screen.findByText(t.overviewFindFaces)) as HTMLButtonElement;
    await expect.poll(() => button.disabled).toBe(false);
    fireEvent.click(button);
    await expect.poll(() => analyses.at(-1)).toMatchObject({ forceIndex: true });
  });
});
