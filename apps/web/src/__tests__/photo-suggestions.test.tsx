import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { VersoStudio } from "../components/VersoStudio";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import { forgetAllDrafts } from "../utils/draftStorage";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");

// The engine looks at the pictures for real: a busy computer needs some time.
configure({ asyncUtilTimeout: 10_000 });

let archive: Archive;

describe("the suggestions of the panel", () => {
  afterEach(async () => {
    cleanup();
    clearAllMediaScopeCaches();
    forgetAllDrafts();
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
    await call("analyzeFolderScans", { ruleID, forceIndex: true });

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

    // Clicking Apply writes to the first photo AND pops up the banner for the second one
    fireEvent.click(screen.getByRole("button", { name: /Appliquer \(1\)/i }));
    const banner = await screen.findByTestId("similar-scene-propagation-banner");
    const { matches } = await call("findVisuallySimilarPhotos", {
      ruleID,
      anchorFilePath: filePath,
    });
    expect(matches.map((match) => match.filename)).toEqual([`${second}.jpg`]);
    expect(banner.textContent).toContain(`${matches[0].similarityPct}%`);
    const christmas = "1997:12:25 12:00:00";
    const saved = await archive.photo(`${folder}/${first}`);
    expect(saved).toMatchObject({ captureDateRaw: christmas, people: ["Maman"] });
    expect(saved.caption).toContain("Maman");
    expect((await archive.photo(`${folder}/${second}.jpg`)).captureDateRaw ?? null).toBeNull();

    // Clicking the 1-click propagation button writes the verified date, and only it, to the second
    fireEvent.click(screen.getByTestId("similar-scene-apply-btn"));
    await waitFor(async () =>
      expect((await archive.photo(`${folder}/${second}.jpg`)).captureDateRaw).toBe(christmas),
    );
    expect((await archive.photo(`${folder}/${second}.jpg`)).caption ?? null).toBeNull();
    await waitFor(() => expect(notices).toContain(fill(t.similarSceneAppliedNotice, { count: 1 })));
    expect(errors).toEqual([]);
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
    const apply = () => screen.getByRole<HTMLButtonElement>("button", { name: /Appliquer \(1\)/i });
    fireEvent.change(date, { target: { value: "l'année du verglas" } });
    await screen.findByText(t.studioDateInvalidHint);
    expect(apply().disabled).toBe(true);

    fireEvent.change(date, { target: { value: "vers 1962" } });
    await screen.findByText(t.datePrecisionApproximate);
    fireEvent.click(apply());
    await waitFor(async () =>
      expect(await archive.photo("a.jpg")).toMatchObject({
        captureDateRaw: "1962:01:01 12:00:00",
        caption: "Au lac.\nVers 1962",
      }),
    );
  });
});
