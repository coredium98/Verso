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
import { versoBridge } from "../bridge/client";
import { FolderOverview } from "../components/FolderOverview";
import { clearAllMediaScopeCaches, followFiles } from "../hooks/useFolderMediaStore";
import type { RunCommand } from "../hooks/usePhotoFiles";
import { useTodoProgress } from "../hooks/useTodoProgress";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { AppSnapshot, MediaMetadataPatchDTO, TodoKind } from "../types/domain";
import { openArchive, type Archive } from "./archive";
import { openTodoRow } from "./openTodoRow";

const t = getCatalog("fr");

let archive: Archive;

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  await archive?.close();
});

it("opens one row at a time, and starts again in another folder", () => {
  const order: TodoKind[] = ["sameEvents", "faces"];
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
async function renderOverview(runCommand: RunCommand = async () => null) {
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
      runCommand={runCommand}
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

  it("names the photos of a camera after their folder, and only those", async () => {
    await open({ "Chalet/IMG_0412.jpg": complete, "Chalet/Rose au lac.jpg": complete });
    await archive.call("setGlobalPause", { paused: false });
    const errors = await renderOverview(async (command, payload) => {
      const next = (await versoBridge.invoke(command, payload)) as AppSnapshot;
      followFiles(next);
      return next;
    });
    const row = await screen.findByTestId("todo-row-cameraNames");
    within(row).getByText(fill(t.cameraNamesTitle, { count: 1 }));
    await openTodoRow("cameraNames");
    expect(await archive.names()).toContain("Chalet/IMG_0412.jpg");
    fireEvent.click(screen.getByText(fill(t.cameraNamesRename, { count: 1 })));
    await waitFor(async () =>
      expect(await archive.names()).toEqual(["Chalet/Chalet-1.jpg", "Chalet/Rose au lac.jpg"]),
    );
    await waitFor(() => expect(screen.queryByTestId("todo-row-cameraNames")).toBeNull());
    expect(errors).toEqual([]);
  });

  it("can look for more faces", async () => {
    await open({ "a.jpg": complete });
    const analyzed = async () => (await archive.call("getAIIndexStats", {})).indexedPhotoCount;
    const errors = await renderOverview();
    const button = await screen.findByRole<HTMLButtonElement>("button", {
      name: t.overviewFindFaces,
    });
    await waitFor(() => expect(button.disabled).toBe(false));
    // Opening a folder only reads what is already known.
    expect(await analyzed()).toBe(0);
    fireEvent.click(button);
    await waitFor(async () => expect(await analyzed()).toBe(1), { timeout: 20_000 });
    expect(errors).toEqual([]);
  }, 30_000);
});
