import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { VersoStudio } from "../components/VersoStudio";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import type {
  FolderRuleDTO,
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  PhotoScanInsightDTO,
  SharedPlaceDTO,
} from "../types/domain";
import {
  composeLocalPhotoCaption,
  extractRollPrefix,
  predictBatchEventGroups,
  findRollsWithoutPlace,
  rollPlaceGroups,
  predictDateForPhoto,
} from "../utils/aiPredictions";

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
  afterEach(() => {
    cleanup();
    clearAllMediaScopeCaches();
    delete window.webkit;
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
    const p1 = makePhoto({
      filePath: "/archive/1990s/1997 - Noel/675757 - Noel 1997 - 01.tif",
      filename: "675757 - Noel 1997 - 01.tif",
      relativeFolder: "1990s/1997 - Noel",
      people: ["Maman"],
    });
    const p2 = makePhoto({
      filePath: "/archive/1990s/1997 - Noel/675757 - Noel 1997 - 02.tif",
      filename: "675757 - Noel 1997 - 02.tif",
      relativeFolder: "1990s/1997 - Noel",
    });

    const appliedBatches: Array<{ filePaths: string[]; exifDateString?: string | null }> = [];
    let currentItems = [p1, p2];

    window.webkit = {
      messageHandlers: {
        verso: {
          async postMessage(message: unknown) {
            const req = message as { command: string; payload?: Record<string, unknown> };
            if (req.command === "findEventPlace") {
              return JSON.stringify({ ok: true, data: null });
            }
            if (req.command === "listFolderMedia") {
              return JSON.stringify({ ok: true, data: currentItems });
            }
            if (req.command === "analyzeFolderScans") {
              return JSON.stringify({
                ok: true,
                data: {
                  insights: {
                    [p1.filePath]: {
                      filePath: p1.filePath,
                      suggestedRotationDeg: 0,
                      sceneTags: ["christmas_tree", "indoor"],
                    },
                    [p2.filePath]: {
                      filePath: p2.filePath,
                      suggestedRotationDeg: 0,
                      sceneTags: ["christmas_tree", "indoor"],
                    },
                  },
                  duplicateGroups: [],
                  dismissedKeys: [],
                },
              });
            }
            if (req.command === "analyzeFolderPeople") {
              return JSON.stringify({
                ok: true,
                data: {
                  engineName: "arcface-r100-ane",
                  isBiometricModelLoaded: true,
                  indexedPhotoCount: 2,
                  totalLocalPhotoCount: 2,
                  knownSuggestions: [],
                  unknownClusters: [],
                },
              });
            }
            if (req.command === "applyMetadataBatch") {
              const payload = req.payload as {
                filePaths: string[];
                patch: MediaMetadataPatchDTO;
              };
              appliedBatches.push({
                filePaths: payload.filePaths,
                exifDateString: payload.patch.exifDateString,
              });
              currentItems = currentItems.map((it) =>
                payload.filePaths.includes(it.filePath)
                  ? {
                      ...it,
                      captureDateRaw: payload.patch.exifDateString ?? it.captureDateRaw,
                      caption: payload.patch.caption ?? it.caption,
                    }
                  : it,
              );
              return JSON.stringify({
                ok: true,
                data: {
                  updatedCount: payload.filePaths.length,
                  failedCount: 0,
                  canUndoMetadata: true,
                  updatedItems: currentItems.filter((it) =>
                    payload.filePaths.includes(it.filePath),
                  ),
                },
              });
            }
            if (req.command === "findVisuallySimilarPhotos") {
              return JSON.stringify({
                ok: true,
                data: {
                  anchorFilePath: p1.filePath,
                  matches: [
                    {
                      filePath: p2.filePath,
                      filename: p2.filename,
                      relativeFolder: p2.relativeFolder ?? "",
                      similarityPct: 91,
                      hasDate: false,
                      hasPlace: false,
                    },
                  ],
                },
              });
            }
            return JSON.stringify({ ok: true, data: {} });
          },
        },
      },
    };

    const rule: FolderRuleDTO = {
      id: "rule-ai-18",
      folderPath: "/archive",
      folderName: "Archive",
      isEnabled: true,
      targetMode: "subfolders",
      customPrefix: "",
      effectiveDirectPrefix: "Archive",
      separator: "-",
      zeroPadDigits: 2,
      counterScope: "perPrefix",
      mediaFilter: "photosOnly",
      lowercaseExtension: true,
      includeNestedSubfolders: true,
      knownPrefixes: [],
      directNextSequencePreview: "Archive-01",
      discoveredSubfolders: [],
    };

    const notices: string[] = [];
    render(
      <VersoStudio
        rule={rule}
        albums={[]}
        lives={{ birthYears: {}, deathYears: {} }}
        selectedSubfolderPath="1990s/1997 - Noel"
        onSelectSubfolderPath={() => {}}
        viewMode="gallery"
        onChangeViewMode={() => {}}
        language="fr"
        t={getCatalog("fr")}
        onQuickLook={() => {}}
        runCommand={async () => null}
        onStatusNotice={(m) => notices.push(m)}
        onError={() => {}}
      />,
    );

    // Select first photo via Gallery filmstrip button
    const thumbImg = await screen.findByAltText(p1.filename);
    fireEvent.click(thumbImg.closest("button") ?? thumbImg);

    // Both smart predicted date ("Noël 1997") and local AI caption suggestions appear cleanly
    const verifyDateBtn = await screen.findByTestId("verify-predicted-date-btn");
    const insertCaptionBtn = await screen.findByTestId("insert-ai-caption-btn");
    fireEvent.click(verifyDateBtn);
    fireEvent.click(insertCaptionBtn);

    // Clicking Apply writes to p1 AND pops up the same-scene visual propagation banner for p2
    const applyBtn = screen.getByRole("button", { name: /Appliquer \(1\)/i });
    fireEvent.click(applyBtn);

    const propBanner = await screen.findByTestId("similar-scene-propagation-banner");
    expect(propBanner.textContent).toContain("91%");

    // Clicking the 1-click propagation button writes the verified date to p2
    const propApplyBtn = screen.getByTestId("similar-scene-apply-btn");
    fireEvent.click(propApplyBtn);

    await waitFor(() => {
      expect(appliedBatches.length).toBe(2);
    });
    expect(appliedBatches[0].filePaths).toEqual([p1.filePath]);
    expect(appliedBatches[0].exifDateString).toBe("1997:12:25 12:00:00");
    expect(appliedBatches[1].filePaths).toEqual([p2.filePath]);
    expect(appliedBatches[1].exifDateString).toBe("1997:12:25 12:00:00");
    expect(notices.some((n) => n.includes("1 photo"))).toBe(true);
  });
});
