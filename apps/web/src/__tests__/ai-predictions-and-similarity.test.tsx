import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { VersoStudio } from "../components/VersoStudio";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { MediaMetadataDTO, PhotoScanInsightDTO, SharedPlaceDTO } from "../types/domain";
import {
  composeLocalPhotoCaption,
  extractRollPrefix,
  predictBatchEventGroups,
  findRollsWithoutPlace,
  rollPlaceGroups,
  predictDateForPhoto,
} from "../utils/aiPredictions";
import { forgetAllDrafts } from "../utils/draftStorage";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");

// The engine looks at the pictures for real: a busy computer needs some time.
configure({ asyncUtilTimeout: 10_000 });

let archive: Archive;

function makePhoto(
  overrides: Partial<MediaMetadataDTO> & { filePath: string; filename: string },
): MediaMetadataDTO {
  return {
    mediaKind: "photo",
    fileSizeBytes: 512_000,
    pixelWidth: 1600,
    pixelHeight: 1200,
    relativeFolder: "",
    modifiedAtUnixMs: 1_700_000_000_000,
    isCloudEvicted: false,
    metadataLoaded: true,
    people: [],
    faceRegions: [],
    ...overrides,
  };
}

describe("Local AI event/roll predictions, bilingual captions, and same-scene propagation (v1.8.0)", () => {
  afterEach(async () => {
    cleanup();
    clearAllMediaScopeCaches();
    forgetAllDrafts();
    await archive?.close();
  });

  it("extracts roll prefixes, predicts dates from holiday/season/filename/roll siblings, and groups batches cleanly", () => {
    expect(extractRollPrefix("596295-004.tif")).toBe("596295");
    expect(extractRollPrefix("675757 - Noel 1997 - 01.tif")).toBe("675757");
    expect(extractRollPrefix("ZDIRECTFILM - 20 Ans - 03.tif")).toBe("ZDIRECTFILM");
    expect(extractRollPrefix("IMG_0042.jpg")).toBeNull();

    const photos: MediaMetadataDTO[] = [
      makePhoto({
        filePath: "/archive/1980s/1980 - Vacance/Vacance - 1985 - 004.tif",
        filename: "Vacance - 1985 - 004.tif",
        relativeFolder: "1980s/1980 - Vacance",
      }),
      makePhoto({
        filePath: "/archive/1990s/1997 - Noel/675757 - Noel 1997 - 01.tif",
        filename: "675757 - Noel 1997 - 01.tif",
        relativeFolder: "1990s/1997 - Noel",
      }),
      makePhoto({
        filePath: "/archive/1990s/1995 - Été/596295-001.tif",
        filename: "596295-001.tif",
        relativeFolder: "1990s/1995 - Été",
        captureDateRaw: "1995:07:30 12:00:00",
        city: "Montréal",
        sublocation: "Parc aquatique",
      }),
      makePhoto({
        filePath: "/archive/1990s/1995 - Été/596295-002.tif",
        filename: "596295-002.tif",
        relativeFolder: "1990s/1995 - Été",
      }),
    ];

    // Filename year 1985 overrides conflicting parent folder 1980
    const pred1985 = predictDateForPhoto(photos[0], photos, undefined, "fr");
    expect(pred1985?.dateInputValue).toBe("1985");
    expect(pred1985?.source).toBe("filename");
    expect(pred1985?.confidence).toBeGreaterThanOrEqual(88);

    // Holiday Noel 1997 resolves cleanly to 1997-12-25
    const predNoel = predictDateForPhoto(photos[1], photos, undefined, "fr");
    expect(predNoel?.dateInputValue).toBe("1997-12-25");
    expect(predNoel?.displayLabel).toBe("Noël 1997");
    expect(predNoel?.confidence).toBe(92);

    // Roll sibling 596295-002 inherits verified exact date 1995-07-30 from 596295-001
    const predSibling = predictDateForPhoto(photos[3], photos, undefined, "fr");
    expect(predSibling?.dateInputValue).toBe("1995-07-30");
    expect(predSibling?.source).toBe("rollSibling");
    expect(predSibling?.confidence).toBe(91);

    // Batch event groups and roll place propagation groups both materialize without touching already dated/located files
    const eventGroups = predictBatchEventGroups(photos, {}, new Set(), "fr");
    expect(eventGroups.length).toBe(3);

    const rolls = findRollsWithoutPlace(photos, new Set());
    expect(rolls.map(({ filePaths }) => filePaths)).toEqual([
      [photos[2].filePath, photos[3].filePath],
    ]);
    const choice = {
      gps: null,
      sublocation: "Parc aquatique",
      city: "Montréal",
      state: null,
      country: null,
      photoCount: 1,
    };
    const place = { choices: [choice], isSure: true, missing: [photos[3].filePath] };
    const groupsFor = (found: SharedPlaceDTO, dismissed = new Set<string>()) =>
      rollPlaceGroups(rolls, [found], photos, dismissed, "fr");
    // A roll that went to two places, or a photo that was refused, gets no suggestion.
    expect(groupsFor({ ...place, isSure: false })).toEqual([]);
    expect(groupsFor(place, new Set([`pred_place:${photos[3].filePath}`]))).toEqual([]);
    // Their event already gives them a place.
    expect(findRollsWithoutPlace(photos, new Set([photos[3].filePath]))).toEqual([]);
    const placeGroups = groupsFor(place);
    expect(placeGroups.length).toBe(1);
    expect(placeGroups[0].filePaths).toEqual([photos[3].filePath]);
    expect(placeGroups[0].placeLabel).toContain("Parc aquatique");
  });

  it("composes natural FR and EN offline captions only when caption is empty and signals are sufficient", () => {
    const photo = makePhoto({
      filePath: "/archive/1995 - Été/596295-004.tif",
      filename: "596295-004.tif",
      relativeFolder: "1990s/1995 - Été",
      captureDateRaw: "1995:07:30 12:00:00",
      city: "Montréal",
      people: ["Papa", "Maman"],
    });
    const insight: PhotoScanInsightDTO = {
      filePath: photo.filePath,
      suggestedRotationDeg: 0,
      sceneTags: ["beach", "umbrella", "outdoor"],
    };

    const frCap = composeLocalPhotoCaption(photo, insight, "fr");
    expect(frCap).not.toBeNull();
    expect(frCap?.caption).toContain("plage");
    expect(frCap?.caption).toContain("Papa et Maman");
    expect(frCap?.caption).toContain("Montréal");

    const enCap = composeLocalPhotoCaption(photo, insight, "en");
    expect(enCap).not.toBeNull();
    expect(enCap?.caption).toContain("beach");
    expect(enCap?.caption).toContain("Papa and Maman");

    // Never overwrites an existing caption
    const alreadyCaptioned = makePhoto({
      ...photo,
      caption: "Souvenir déjà écrit",
    });
    expect(composeLocalPhotoCaption(alreadyCaptioned, insight, "fr")).toBeNull();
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
});
