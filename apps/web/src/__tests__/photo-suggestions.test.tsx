import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { VersoStudio } from "../components/VersoStudio";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { useSimilarScenes } from "../hooks/useSimilarScenes";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import { closeDrafts } from "../utils/draftStorage";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");

let archive: Archive;

describe("the suggestions of the panel", () => {
  afterEach(async () => {
    cleanup();
    clearAllMediaScopeCaches();
    await closeDrafts();
    await archive?.close();
  });

  it("surfaces side-panel date/caption predictions and triggers 1-click same-scene propagation banner in VersoStudio", async () => {
    const folder = "1990s/1997 - Noel";
    const first = "675757 - Noel 1997 - 01.jpg";
    const second = "675757 - Noel 1997 - 02";
    archive = await openArchive([`${folder}/${first}`]);
    const { call, ruleID } = archive;
    await call("setGlobalPause", { paused: true });
    const [filePath] = await archive.pathsOf([`${folder}/${first}`]);

    // The same scene: a crop that keeps almost all of the first photo.
    const area = { x: 0.02, y: 0.02, width: 0.96, height: 0.96 };
    const copy = await call("saveCroppedCopy", { filePath, degrees: 0, area });
    await call("renamePhoto", { filePath: copy.outputPath, name: second });
    await archive.write(`${folder}/${first}`, { people: ["Maman"] });
    await call("analyzeFolderPeople", { ruleID, forceIndex: true });

    const { rules } = await call("getSnapshot", {});
    const notices: string[] = [];
    const errors: string[] = [];
    render(
      <VersoStudio
        rule={rules[0]}
        albums={[]}
        lives={{ birthYears: {}, deathYears: {} }}
        selectedSubfolderPath={folder}
        onSelectSubfolderPath={() => {}}
        viewMode="gallery"
        onChangeViewMode={() => {}}
        language="fr"
        t={t}
        onQuickLook={() => {}}
        runCommand={async () => null}
        onStatusNotice={(m) => notices.push(m)}
        onError={(message) => errors.push(message)}
      />,
    );

    // Select first photo via Gallery filmstrip button
    const thumbImg = await screen.findByAltText(first);
    fireEvent.click(thumbImg.closest("button") ?? thumbImg);

    // Both smart predicted date ("Noël 1997") and local AI caption suggestions appear cleanly
    fireEvent.click(await screen.findByTestId("verify-predicted-date-btn"));
    fireEvent.click(await screen.findByTestId("insert-ai-caption-btn"));

    // Accepting writes to the first photo AND pops up the banner for the second one
    const banner = await screen.findByTestId("similar-scene-propagation-banner");
    const { matches } = await call("findVisuallySimilarPhotos", {
      ruleID,
      anchorFilePath: filePath,
    });
    expect(matches.map((match) => match.filename)).toEqual([`${second}.jpg`]);
    expect(banner.textContent).toContain(`${matches[0].similarityPct}%`);
    const christmas = "1997:12:25 12:00:00";
    await waitFor(async () =>
      expect(await archive.photo(`${folder}/${first}`)).toMatchObject({
        captureDateRaw: christmas,
        people: ["Maman"],
        caption: expect.stringContaining("Maman"),
      }),
    );
    expect((await archive.photo(`${folder}/${second}.jpg`)).captureDateRaw ?? null).toBeNull();

    // Clicking the 1-click propagation button writes the verified date, and only it, to the second
    // The photo is written a little before the interface is ready for the next change.
    const apply = screen.getByTestId<HTMLButtonElement>("similar-scene-apply-btn");
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    await waitFor(async () =>
      expect((await archive.photo(`${folder}/${second}.jpg`)).captureDateRaw).toBe(christmas),
    );
    expect((await archive.photo(`${folder}/${second}.jpg`)).caption ?? null).toBeNull();
    await waitFor(() => expect(notices).toContain(fill(t.similarSceneAppliedNotice, { count: 1 })));
    expect(errors).toEqual([]);
  }, 30_000);

  it("only offers what the similar photos miss, and only for the last save", async () => {
    archive = await openArchive(["Lac/a.jpg"]);
    const { call, ruleID } = archive;
    await call("setGlobalPause", { paused: true });
    const [filePath] = await archive.pathsOf(["Lac/a.jpg"]);
    const area = { x: 0.02, y: 0.02, width: 0.96, height: 0.96 };
    for (const name of ["b", "c"]) {
      const copy = await call("saveCroppedCopy", { filePath, degrees: 0, area });
      await call("renamePhoto", { filePath: copy.outputPath, name });
    }
    await archive.write("Lac/b.jpg", { dateText: "1974" });
    await archive.write("Lac/c.jpg", { city: "Percé" });
    await call("analyzeFolderPeople", { ruleID, forceIndex: true });
    const [b, c] = await archive.pathsOf(["Lac/b.jpg", "Lac/c.jpg"]);

    const { result, rerender } = renderHook(({ folder }) => useSimilarScenes(ruleID, folder), {
      initialProps: { folder: "Lac" as string | null },
    });
    const saved = { dateText: "1981", city: "Gaspé" };
    await act(() => result.current.lookFor(new Set([filePath]), saved, "1981"));
    expect(result.current.scenes?.edits).toEqual([
      { filePaths: [c], patch: { dateText: "1981" } },
      { filePaths: [b], patch: { city: "Gaspé" } },
    ]);
    act(() => result.current.close());

    // The person goes to another folder before the answer.
    let answer = () => {};
    archive.delay("findVisuallySimilarPhotos", new Promise((resolve) => (answer = resolve)));
    const late = result.current.lookFor(new Set([filePath]), saved, "1981");
    rerender({ folder: null });
    answer();
    await act(() => late);
    expect(result.current.scenes).toBeNull();
    rerender({ folder: "Lac" });
    expect(result.current.scenes).toBeNull();
  }, 30_000);

  it("keeps the caption when a date is approximate, and never saves a text that is no date", async () => {
    archive = await openArchive(["a.jpg"]);
    await archive.call("setGlobalPause", { paused: true });
    await archive.write("a.jpg", { caption: "Au lac." });
    const { rules } = await archive.call("getSnapshot", {});
    render(
      <VersoStudio
        rule={rules[0]}
        albums={[]}
        lives={{ birthYears: {}, deathYears: {} }}
        selectedSubfolderPath={null}
        onSelectSubfolderPath={() => {}}
        viewMode="gallery"
        onChangeViewMode={() => {}}
        language="fr"
        t={t}
        onQuickLook={() => {}}
        runCommand={async () => null}
        onStatusNotice={() => {}}
        onError={() => {}}
      />,
    );
    const image = await screen.findByAltText("a.jpg");
    fireEvent.click(image.closest("button") ?? image);
    const date = await screen.findByLabelText(t.studioWhenHeading);
    date.focus();
    fireEvent.change(date, { target: { value: "l'année du verglas" } });
    await screen.findByText(t.studioDateInvalidHint);
    date.blur();
    expect(archive.asked).not.toContain("applyMetadataBatch");

    date.focus();
    fireEvent.change(date, { target: { value: "vers 1962" } });
    await screen.findByText(t.datePrecisionApproximate);
    date.blur();
    await waitFor(async () =>
      expect(await archive.photo("a.jpg")).toMatchObject({
        captureDateRaw: "1962:01:01 12:00:00",
        caption: "Au lac.\nVers 1962",
      }),
    );
  });
});
