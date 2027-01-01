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

describe("the photos that look the same", () => {
  it("go to the trash when the person does not keep them, and an undo brings them back", async () => {
    archive = await openArchive(["sharp.jpg", "soft.jpg", "other.jpg"]);
    await archive.call("setGlobalPause", { paused: true });
    await archive.write("sharp.jpg", { people: ["Zoé"] });
    await archive.write("soft.jpg", { people: ["Zoé", "Ana"], caption: "Au chalet" });
    await archive.saveAnalysis("sharp.jpg", { dhash: 0xf0f0, sharpness: 90 });
    await archive.saveAnalysis("soft.jpg", { dhash: 0xf0f1, sharpness: 20 });
    await archive.saveAnalysis("other.jpg", { dhash: 0xffff0000, sharpness: 50 });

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
    fireEvent.click(await screen.findByText(t.duplicatesChooseAction));
    const dialog = within(screen.getByTestId("duplicates-dialog"));
    const keeps = (name: string) =>
      dialog.getByLabelText<HTMLInputElement>(fill(t.duplicatesKeepPhoto, { name }));
    const confirm = (count: number) =>
      dialog.getByText<HTMLButtonElement>(fill(t.duplicatesTrashAction, { count }));
    const warning = () => dialog.queryByRole("status")?.textContent ?? null;

    // The best one is chosen. What only the other one says is told before it leaves.
    expect([keeps("sharp.jpg").checked, keeps("soft.jpg").checked]).toEqual([true, false]);
    expect(dialog.queryByText("other.jpg")).toBeNull();
    expect(warning()).toBe(fill(t.duplicatesLostDetails, { details: "Ana, Au chalet" }));
    expect(confirm(1).disabled).toBe(false);

    // Everything, or nothing, leaves no choice to confirm.
    fireEvent.click(keeps("soft.jpg"));
    expect([warning(), confirm(0).disabled]).toEqual([null, true]);
    fireEvent.click(keeps("sharp.jpg"));
    fireEvent.click(keeps("soft.jpg"));
    expect([warning(), confirm(0).disabled]).toEqual([null, true]);

    // The other one says all that this one says.
    fireEvent.click(keeps("soft.jpg"));
    expect(warning()).toBeNull();
    fireEvent.click(confirm(1));
    await waitFor(() => expect(screen.queryByTestId("duplicates-dialog")).toBeNull());
    expect((await archive.names()).sort()).toEqual(["other.jpg", "soft.jpg"]);
    expect(notices).toEqual([fill(t.trashedPhotosNotice, { count: 1 })]);
    await waitFor(() => expect(screen.queryByText(t.duplicatesChooseAction)).toBeNull());

    followFiles((await archive.call("undoLatestAction", {})).snapshot as AppSnapshot);
    await screen.findByText(t.duplicatesChooseAction);
    expect((await archive.names()).sort()).toEqual(["other.jpg", "sharp.jpg", "soft.jpg"]);
  });
});
