import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FolderOverview } from "../components/FolderOverview";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import { openArchive, type Archive } from "./archive";
import { findTodo } from "./findTodo";
import { openTodoRow } from "./openTodoRow";

const t = getCatalog("fr");

let archive: Archive;

async function open(files: string[]) {
  archive = await openArchive(files);
  await archive.call("setGlobalPause", { paused: true });
}

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  await archive?.close();
});

describe("the suggestions and the touch-ups of a folder", () => {
  it("renders high-confidence safe approval, batch lossless rotations, non-destructive color restorations, and duplicate sharpness badge", async () => {
    const folder = "1990s/1997 - Noel/675757 - Noel 1997";
    const [first, second] = [`${folder} - 01.jpg`, `${folder} - 02.jpg`];
    await open([first, second]);
    const place = { x: 0.5, y: 0.4, width: 0.2, height: 0.2 };
    const maman = { id: "maman", name: "Maman", source: "manual", ...place };
    await archive.write(first, { faceRegions: [maman] });
    // The same face and the same picture twice. Only the first one is sideways, yellow and sharp.
    const face = { ...place, embedding: Array.from({ length: 512 }, (_, i) => Math.sin(i)) };
    const scan = { dhash: 0x0f0f, sceneTags: ["christmas_tree"] };
    const yellow = { rotationDeg: 90, colorCast: "warm_yellow", sharpness: 86.4 };
    await archive.saveAnalysis(first, { ...scan, ...yellow }, [face]);
    await archive.saveAnalysis(second, { ...scan, colorCast: "neutral", sharpness: 41.2 }, [face]);

    const { rules } = await archive.call("getSnapshot", {});
    const notices: string[] = [];
    const errors: string[] = [];
    render(
      <FolderOverview
        rule={rules[0]}
        albums={[]}
        lives={{ birthYears: {}, deathYears: {} }}
        selectedSubfolderPath={null}
        language="fr"
        t={t}
        onQuickLook={() => {}}
        runCommand={async () => null}
        onStatusNotice={(m) => notices.push(m)}
        onError={(message) => errors.push(message)}
      />,
    );

    // 1. The list shows what was found, and the duplicates show which one is the sharpest
    expect(await screen.findByText(new RegExp(t.overviewDuplicateSharpest))).toBeTruthy();
    await openTodoRow("suggestions");
    await screen.findByText(fill(t.aiQueueSafeFaces, { count: 1 }));

    // 2. One-click "Approve all high-confidence" approves both the known face and the dates of Noel 1997
    fireEvent.click(await screen.findByTestId("ai-queue-approve-all-safe-btn"));
    const christmas = { captureDateRaw: "1997:12:25 12:00:00" };
    await waitFor(async () => {
      expect(await archive.photo(first)).toMatchObject(christmas);
      expect(await archive.photo(second)).toMatchObject({
        ...christmas,
        faceRegions: [{ name: "Maman" }],
      });
    });

    // 3. Batch lossless rotation button rotates the 90 deg scan
    const [filePath, otherPath] = await archive.pathsOf([first, second]);
    const pictureOf = async (path: string) =>
      (await archive.call("previewPhotoRestoration", { filePath: path, strength: 0 }))
        .beforeDataUrl;
    const [sideways, other] = await Promise.all([filePath, otherPath].map(pictureOf));
    await openTodoRow("retouches");
    fireEvent.click(await screen.findByTestId("ai-queue-rotate-90-btn"));
    await waitFor(async () => expect(await pictureOf(filePath)).not.toBe(sideways));
    await waitFor(() => expect(screen.queryByTestId("ai-queue-rotate-90-btn")).toBeNull());
    expect(await pictureOf(otherPath)).toBe(other);

    // 4. Batch vintage color restoration saves a non-destructive copy
    const upright = await archive.photo(first);
    fireEvent.click(await screen.findByTestId("ai-queue-restore-batch-btn"));
    await waitFor(async () =>
      expect((await archive.names()).sort()).toEqual(
        [first, second, `${folder} - 01_restaurée.jpg`].sort(),
      ),
    );
    await waitFor(() =>
      expect(notices).toContain(fill(t.aiQueueRestoredBatchNotice, { count: 1 })),
    );
    expect(await archive.photo(first)).toEqual(upright);
    expect(errors).toEqual([]);

    // Three more quarter turns give back the first picture: the button made exactly one.
    await archive.call("rotateMediaLossless", { filePaths: [filePath], degreesClockwise: 270 });
    expect(await pictureOf(filePath)).toBe(sideways);
  }, 30_000);

  it("counts the copies that were made before one of them failed", async () => {
    await open(["Boîte/a.jpg", "Boîte/b.jpg"]);
    for (const file of ["Boîte/a.jpg", "Boîte/b.jpg"]) {
      await archive.saveAnalysis(file, { colorCast: "warm_yellow" });
    }
    const { rules } = await archive.call("getSnapshot", {});
    const notices: string[] = [];
    const errors: string[] = [];
    render(
      <FolderOverview
        rule={rules[0]}
        albums={[]}
        lives={{ birthYears: {}, deathYears: {} }}
        selectedSubfolderPath={null}
        language="fr"
        t={t}
        onQuickLook={() => {}}
        runCommand={async () => null}
        onStatusNotice={(m) => notices.push(m)}
        onError={(message) => errors.push(message)}
      />,
    );
    await openTodoRow("retouches");
    const button = await screen.findByTestId("ai-queue-restore-batch-btn");
    await archive.removeFile("Boîte/b.jpg");
    fireEvent.click(button);

    await waitFor(() => expect(errors).toHaveLength(1));
    await waitFor(() =>
      expect(notices).toEqual([fill(t.aiQueueRestoredBatchNotice, { count: 1 })]),
    );
    expect(await archive.names()).toContain("Boîte/a_restaurée.jpg");
  });

  it("does not suggest again what was refused earlier", async () => {
    await open(["1997 - Noel/001.jpg", "1997 - Noel/002.jpg"]);
    await archive.saveAnalysis("1997 - Noel/001.jpg", { sceneTags: ["christmas_tree"] });
    const { dates, captions } = (await findTodo(archive)).suggestions;
    expect(dates).toHaveLength(1);
    expect(captions).not.toEqual([]);

    const keys = [...dates[0].dismissKeys, ...captions.map((entry) => entry.dismissKey)];
    await archive.call("dismissAISuggestions", { keys });
    expect((await findTodo(archive)).suggestions).toMatchObject({ dates: [], captions: [] });
  });
});
