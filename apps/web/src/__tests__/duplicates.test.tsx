import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { versoBridge } from "../bridge/client";
import { FolderOverview } from "../components/FolderOverview";
import { clearAllMediaScopeCaches, followFiles } from "../hooks/useFolderMediaStore";
import type { RunCommand } from "../hooks/usePhotoFiles";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { AppSnapshot } from "../types/domain";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");

let archive: Archive;

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  await archive?.close();
});

const runCommand: RunCommand = async (command, payload) => {
  const next = (await versoBridge.invoke(command, payload)) as AppSnapshot;
  followFiles(next);
  return next;
};

/** Opens the overview of a folder whose photos look the same two by two. */
async function openOverview() {
  await archive.saveAnalysis("sharp.jpg", { dhash: 0xf0f0, sharpness: 90 });
  await archive.saveAnalysis("soft.jpg", { dhash: 0xf0f1, sharpness: 20 });
  await archive.saveAnalysis("lake.jpg", { dhash: 0xff00ff00, sharpness: 80 });
  await archive.saveAnalysis("lake copy.jpg", { dhash: 0xff00ff01, sharpness: 30 });
  await archive.saveAnalysis("other.jpg", { dhash: 0xffffffff0000, sharpness: 50 });
  const notices: string[] = [];
  const { rules } = await archive.call("getSnapshot", {});
  render(
    <FolderOverview
      rule={rules[0]}
      albums={[]}
      lives={{ birthYears: {}, deathYears: {} }}
      selectedSubfolderPath={null}
      language="fr"
      t={t}
      onQuickLook={() => {}}
      onOpenStudio={() => {}}
      runCommand={runCommand}
      onStatusNotice={(notice) => notices.push(notice)}
      onError={(message) => notices.push(message)}
    />,
  );
  await waitFor(() => expect(screen.getAllByText(t.duplicatesMergeAction)).toHaveLength(2));
  return notices;
}

const files = ["sharp.jpg", "soft.jpg", "lake.jpg", "lake copy.jpg", "other.jpg"];
const dialog = () => within(screen.getByTestId("merge-dialog"));
const undo = async () =>
  followFiles((await archive.call("undoLatestAction", {})).snapshot as AppSnapshot);

describe("the photos that look the same", () => {
  it("merge in the photos that the person keeps, with what the others say", async () => {
    archive = await openArchive(files);
    await archive.call("setGlobalPause", { paused: true });
    await archive.write("sharp.jpg", { people: ["Zoé"] });
    await archive.write("soft.jpg", { people: ["Zoé", "Ana"], caption: "Au chalet", rating: 4 });
    const notices = await openOverview();

    const groups = [...document.querySelectorAll<HTMLElement>(".overview-dup-group")];
    const group = groups.find((found) => within(found).queryByText("sharp.jpg"));
    fireEvent.click(within(group as HTMLElement).getByText(t.duplicatesMergeAction));
    const keeps = (name: string) =>
      dialog().getByLabelText<HTMLInputElement>(fill(t.duplicatesKeepPhoto, { name }));
    const confirm = () => dialog().getByText<HTMLButtonElement>(t.duplicatesMergeConfirm);

    // The best one is chosen, and the person sees what it receives.
    expect([keeps("sharp.jpg").checked, keeps("soft.jpg").checked]).toEqual([true, false]);
    expect(dialog().queryByText("other.jpg")).toBeNull();
    const stars = fill(t.ratingStarsLabel, { count: 4 });
    await dialog().findByText(
      fill(t.duplicatesReceives, { details: `Ana · Au chalet · ${stars}` }),
    );
    expect(confirm().disabled).toBe(false);

    // In large, the arrows put one copy in the place of the other. Escape only closes this view.
    fireEvent.click(dialog().getByAltText(fill(t.duplicatesEnlarge, { name: "soft.jpg" })));
    const large = within(screen.getByTestId("compare"));
    large.getByText("soft.jpg");
    fireEvent.keyDown(large.getByLabelText(t.nextPhotoAction), { key: "ArrowRight" });
    large.getByText("sharp.jpg");
    large.getByText(new RegExp(t.overviewDuplicateSharpest));
    fireEvent.keyDown(large.getByLabelText(t.nextPhotoAction), { key: "Escape" });
    expect(screen.queryByTestId("compare")).toBeNull();
    dialog().getByText(t.duplicatesMergeNote);

    // Everything, or nothing, leaves no choice to confirm.
    fireEvent.click(keeps("soft.jpg"));
    await waitFor(() => expect(confirm().disabled).toBe(true));
    fireEvent.click(keeps("sharp.jpg"));
    // The other one already says all that this one says.
    await dialog().findByText(t.duplicatesNothingToAdd);
    fireEvent.click(keeps("sharp.jpg"));
    fireEvent.click(keeps("soft.jpg"));
    await waitFor(() => expect(confirm().disabled).toBe(false));

    fireEvent.click(confirm());
    await waitFor(() => expect(screen.queryByTestId("merge-dialog")).toBeNull());
    expect(notices).toEqual([fill(t.mergedPhotosNotice, { count: 1 })]);
    expect((await archive.names()).sort()).toEqual(files.filter((f) => f !== "soft.jpg").sort());
    expect((await archive.photo("sharp.jpg")).people).toEqual(["Zoé", "Ana"]);
    await waitFor(() => expect(screen.getAllByText(t.duplicatesMergeAction)).toHaveLength(1));

    await undo();
    await waitFor(() => expect(screen.getAllByText(t.duplicatesMergeAction)).toHaveLength(2));
    expect((await archive.names()).sort()).toEqual([...files].sort());
    expect((await archive.photo("sharp.jpg")).people).toEqual(["Zoé"]);
  });

  it("merge all at once, and the person says which date is right", async () => {
    archive = await openArchive(files);
    await archive.call("setGlobalPause", { paused: true });
    await archive.write("sharp.jpg", { exifDateString: "1987:12:25 12:00:00" });
    await archive.write("soft.jpg", { exifDateString: "1985:12:25 12:00:00" });
    await archive.write("lake copy.jpg", { people: ["Oncle Armand"] });
    await openOverview();

    fireEvent.click(screen.getByText(fill(t.duplicatesMergeAllAction, { count: 2 })));
    const confirm = (count: number) =>
      dialog().findByText<HTMLButtonElement>(fill(t.duplicatesMergeGroupsConfirm, { count }));
    // These pictures are not copies: nothing leaves before the person says so.
    await waitFor(() => expect(dialog().getAllByText(t.duplicatesMayDiffer)).toHaveLength(2));
    expect(dialog().getByText<HTMLButtonElement>(t.duplicatesMergeConfirm).disabled).toBe(true);
    for (const group of dialog().getAllByRole("checkbox")) fireEvent.click(group);
    // The group that waits for an answer is not counted.
    expect((await confirm(1)).disabled).toBe(false);
    dialog().getByText(fill(t.duplicatesReceives, { details: "Oncle Armand" }));
    const dates = within(dialog().getByRole("group", { name: t.duplicatesWhichDate }));
    const choices = dates.getAllByRole<HTMLInputElement>("radio");
    expect(choices.map(({ checked }) => checked)).toEqual([false, false]);
    fireEvent.click(dates.getByLabelText(/1985/));
    // The questions stay there while the answer is worked out: a quick second click counts too.
    expect(choices.map(({ isConnected }) => isConnected)).toEqual([true, true]);
    await confirm(2);

    // A group can be left aside.
    const lake = dialog().getByLabelText(fill(t.duplicatesMergeGroup, { name: "lake.jpg" }));
    fireEvent.click(lake);
    await confirm(1);
    fireEvent.click(lake);

    fireEvent.click(await confirm(2));
    await waitFor(() => expect(screen.queryByTestId("merge-dialog")).toBeNull());
    expect((await archive.names()).sort()).toEqual(["lake.jpg", "other.jpg", "sharp.jpg"]);
    expect((await archive.photo("sharp.jpg")).captureDateRaw).toMatch(/^1985:12:25/);
    expect((await archive.photo("lake.jpg")).people).toEqual(["Oncle Armand"]);
    await waitFor(() => expect(screen.queryByText(t.duplicatesMergeAction)).toBeNull());

    await undo();
    await waitFor(() => expect(screen.getAllByText(t.duplicatesMergeAction)).toHaveLength(2));
    expect((await archive.names()).sort()).toEqual([...files].sort());
    expect((await archive.photo("sharp.jpg")).captureDateRaw).toMatch(/^1987:12:25/);
  });

  it("are kept together for good, until a new one looks the same", async () => {
    archive = await openArchive(files);
    await archive.call("setGlobalPause", { paused: true });
    await openOverview();
    const shown = () => document.querySelectorAll(".overview-dup-group").length;

    fireEvent.click(screen.getAllByText(t.duplicatesKeepAllAction)[0]);
    await waitFor(() => expect(shown()).toBe(1));
    fireEvent.click(screen.getByText(t.duplicatesKeepAllAction));
    await waitFor(() => expect(shown()).toBe(0));

    // The next time, they are still kept. Nothing left the folder.
    cleanup();
    clearAllMediaScopeCaches();
    const { rules } = await archive.call("getSnapshot", {});
    const todo = await archive.call("findFolderTodo", {
      ruleID: rules[0].id,
      relativeSubfolderPath: null,
      kept: [],
    });
    expect(todo.duplicateGroups).toEqual([]);
    expect((await archive.names()).sort()).toEqual([...files].sort());
  });
});
