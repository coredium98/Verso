import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { openTodoRow } from "./openTodoRow";
import { FolderOverview } from "../components/FolderOverview";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { useReviewSuggestions } from "../hooks/useReviewSuggestions";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { FolderRuleDTO, MediaMetadataDTO, MediaMetadataPatchDTO } from "../types/domain";

const t = getCatalog("fr");

afterEach(() => {
  cleanup();
  clearAllMediaScopeCaches();
  delete window.webkit;
});

describe("the suggestions and the touch-ups of a folder", () => {
  it("renders high-confidence safe approval, batch lossless rotations, non-destructive color restorations, and duplicate sharpness badge", async () => {
    let photos: MediaMetadataDTO[] = [
      {
        filePath: "/archive/1990s/1997 - Noel/675757 - Noel 1997 - 01.tif",
        filename: "675757 - Noel 1997 - 01.tif",
        mediaKind: "photo",
        fileSizeBytes: 2_400_000,
        pixelWidth: 2400,
        pixelHeight: 1600,
        relativeFolder: "1990s/1997 - Noel",
        modifiedAtUnixMs: 1_700_000_000_000,
        people: ["Maman"],
        isCloudEvicted: false,
        metadataLoaded: true,
      },
      {
        filePath: "/archive/1990s/1997 - Noel/675757 - Noel 1997 - 02.tif",
        filename: "675757 - Noel 1997 - 02.tif",
        mediaKind: "photo",
        fileSizeBytes: 2_100_000,
        pixelWidth: 2400,
        pixelHeight: 1600,
        relativeFolder: "1990s/1997 - Noel",
        modifiedAtUnixMs: 1_700_000_000_000,
        isCloudEvicted: false,
        metadataLoaded: true,
      },
    ];

    const approvedFaces: Array<{ filePath: string; name: string }> = [];
    const appliedMeta: Array<{ filePaths: string[]; patch: MediaMetadataPatchDTO }> = [];
    const rotatedCalls: Array<{ filePaths: string[]; degreesClockwise: number }> = [];
    const restoredCalls: string[] = [];

    window.webkit = {
      messageHandlers: {
        verso: {
          async postMessage(message: unknown) {
            const req = message as { command: string; payload?: Record<string, unknown> };
            if (req.command === "listFolderMedia") {
              return JSON.stringify({ ok: true, data: photos });
            }
            if (req.command === "findEvents") {
              return JSON.stringify({
                ok: true,
                data: { groups: [], unclearFolders: [], keyPhotos: [] },
              });
            }
            if (req.command === "findBirthYears") {
              return JSON.stringify({ ok: true, data: { people: [], unknown: [], canAsk: false } });
            }
            if (req.command === "findPrintedDates") {
              return JSON.stringify({ ok: true, data: [] });
            }
            if (req.command === "analyzeFolderScans") {
              return JSON.stringify({
                ok: true,
                data: {
                  insights: {
                    [photos[0].filePath]: {
                      filePath: photos[0].filePath,
                      suggestedRotationDeg: 90,
                      sceneTags: ["christmas_tree"],
                      detectedColorCast: "warm_yellow",
                      sharpnessScore: 86.4,
                    },
                    [photos[1].filePath]: {
                      filePath: photos[1].filePath,
                      suggestedRotationDeg: 0,
                      sceneTags: ["christmas_tree"],
                      detectedColorCast: "neutral",
                      sharpnessScore: 41.2,
                    },
                  },
                  dismissedKeys: [],
                  duplicateGroups: [
                    {
                      groupID: "dup-noel",
                      hammingDistance: 1,
                      members: [
                        {
                          filePath: photos[0].filePath,
                          filename: photos[0].filename,
                          relativeFolder: photos[0].relativeFolder ?? "",
                          fileSizeBytes: photos[0].fileSizeBytes,
                          pixelWidth: 2400,
                          pixelHeight: 1600,
                          modifiedAtUnixMs: 1_700_000_000_000,
                          isRecommendedMaster: true,
                          sharpnessScore: 86.4,
                        },
                        {
                          filePath: photos[1].filePath,
                          filename: photos[1].filename,
                          relativeFolder: photos[1].relativeFolder ?? "",
                          fileSizeBytes: photos[1].fileSizeBytes,
                          pixelWidth: 2400,
                          pixelHeight: 1600,
                          modifiedAtUnixMs: 1_700_000_000_000,
                          isRecommendedMaster: false,
                          sharpnessScore: 41.2,
                        },
                      ],
                    },
                  ],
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
                  knownSuggestions: [
                    {
                      id: "face-s1",
                      dismissKey: "face:p2:maman",
                      filePath: photos[1].filePath,
                      filename: photos[1].filename,
                      relativeFolder: photos[1].relativeFolder ?? "",
                      faceRegion: {
                        id: "r1",
                        name: "Maman",
                        x: 0.5,
                        y: 0.4,
                        width: 0.2,
                        height: 0.2,
                        source: "arcface-r100-ane",
                      },
                      suggestedName: "Maman",
                      confidence: 94,
                    },
                  ],
                  unknownClusters: [],
                },
              });
            }
            if (req.command === "approveFaceSuggestions") {
              const p = req.payload as {
                approvals: Array<{ filePath: string; faceRegion: { name: string } }>;
              };
              for (const a of p.approvals) {
                approvedFaces.push({ filePath: a.filePath, name: a.faceRegion.name });
              }
              return JSON.stringify({
                ok: true,
                data: {
                  updatedCount: p.approvals.length,
                  failedCount: 0,
                  canUndoMetadata: true,
                  updatedItems: [],
                },
              });
            }
            if (req.command === "applyMetadataBatch") {
              const p = req.payload as { filePaths: string[]; patch: MediaMetadataPatchDTO };
              appliedMeta.push(p);
              photos = photos.map((it) =>
                p.filePaths.includes(it.filePath)
                  ? {
                      ...it,
                      captureDateRaw: p.patch.exifDateString ?? it.captureDateRaw,
                      caption: p.patch.caption ?? it.caption,
                    }
                  : it,
              );
              return JSON.stringify({
                ok: true,
                data: {
                  updatedCount: p.filePaths.length,
                  failedCount: 0,
                  canUndoMetadata: true,
                  updatedItems: photos.filter((it) => p.filePaths.includes(it.filePath)),
                },
              });
            }
            if (req.command === "rotateMediaLossless") {
              const p = req.payload as { filePaths: string[]; degreesClockwise: number };
              rotatedCalls.push(p);
              return JSON.stringify({
                ok: true,
                data: {
                  updatedCount: p.filePaths.length,
                  failedCount: 0,
                  canUndoMetadata: false,
                  updatedItems: [],
                },
              });
            }
            if (req.command === "saveRestoredPhotoCopy") {
              const p = req.payload as { filePath: string };
              restoredCalls.push(p.filePath);
              return JSON.stringify({
                ok: true,
                data: {
                  outputPath: `${p.filePath}_restored.jpg`,
                  masterPreserved: true,
                  updatedItem: null,
                },
              });
            }
            return JSON.stringify({ ok: true, data: { dismissedCount: 1 } });
          },
        },
      },
    };

    const rule: FolderRuleDTO = {
      id: "rule-queue-19",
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
      <FolderOverview
        rule={rule}
        albums={[]}
        lives={{ birthYears: {}, deathYears: {} }}
        selectedSubfolderPath={null}
        language="fr"
        t={t}
        onQuickLook={() => {}}
        onOpenStudio={() => {}}
        runCommand={async () => null}
        onStatusNotice={(m) => notices.push(m)}
        onError={() => {}}
      />,
    );

    // 1. The list shows what was found, and the duplicates show their sharpness
    expect(await screen.findByText(/Netteté 86\/100/i)).toBeTruthy();
    await openTodoRow("suggestions");
    await screen.findByText(fill(t.aiQueueSafeFaces, { count: 1 }));

    // 2. One-click "Approve all high-confidence" approves both known face (94%) and predicted Noel 1997 dates (92%)
    const safeAllBtn = await screen.findByTestId("ai-queue-approve-all-safe-btn");
    fireEvent.click(safeAllBtn);

    await waitFor(() => {
      expect(approvedFaces.length).toBe(1);
      expect(appliedMeta.some((m) => m.patch.exifDateString === "1997:12:25 12:00:00")).toBe(true);
    });

    await openTodoRow("retouches");
    // 3. Batch lossless rotation button rotates the 90 deg scan
    const rotateBtn = await screen.findByTestId("ai-queue-rotate-90-btn");
    fireEvent.click(rotateBtn);
    await waitFor(() => {
      expect(rotatedCalls.length).toBe(1);
      expect(rotatedCalls[0].degreesClockwise).toBe(90);
    });

    // 4. Batch vintage color restoration saves a non-destructive _restored.jpg copy
    const restoreBtn = await screen.findByTestId("ai-queue-restore-batch-btn");
    fireEvent.click(restoreBtn);
    await waitFor(() => {
      expect(restoredCalls).toEqual([photos[0].filePath]);
    });
    expect(notices.some((n) => n.includes("originaux intacts"))).toBe(true);
  });

  it("does not suggest again what was refused earlier", () => {
    const items: MediaMetadataDTO[] = ["001.jpg", "002.jpg"].map((filename) => ({
      filePath: `/archive/1997 - Noel/${filename}`,
      filename,
      mediaKind: "photo",
      fileSizeBytes: 512_000,
      relativeFolder: "1997 - Noel",
      modifiedAtUnixMs: 1_700_000_000_000,
      isCloudEvicted: false,
      metadataLoaded: true,
    }));
    const { result, rerender } = renderHook(
      ({ refusedKeys }: { refusedKeys: string[] }) =>
        useReviewSuggestions({
          items,
          faceGroups: [],
          insights: {},
          dismissedKeys: new Set(refusedKeys),
          eventPlacedPaths: new Set(),
          printedDates: { withFolder: new Set(), oneByOne: new Set() },
          language: "fr",
        }),
      { initialProps: { refusedKeys: [] as string[] } },
    );
    expect(result.current.dates).toHaveLength(1);

    const scopes = ["pred_date", "ai_caption"];
    rerender({ refusedKeys: items.flatMap((i) => scopes.map((s) => `${s}:${i.filePath}`)) });
    expect(result.current.dates).toEqual([]);
    expect(result.current.captions).toEqual([]);
  });
});
