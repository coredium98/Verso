import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PeopleClusterBanner } from "../components/PeopleClusterBanner";
import { getCatalog } from "../i18n";
import type { MediaMetadataDTO, PeopleAnalysisDTO } from "../types/domain";

afterEach(() => {
  cleanup();
  delete window.webkit;
});

describe("PeopleClusterBanner real WebKit bridge integration (zero mocks)", () => {
  it("renders cold-start face clusters, assigns a person name in batch, and records dismissals", async () => {
    const approvedBatches: Array<Array<{ filePath: string; name: string }>> = [];
    const dismissedBatches: string[][] = [];

    let currentAnalysis: PeopleAnalysisDTO = {
      engineName: "arcface-r100-ane",
      isBiometricModelLoaded: true,
      indexedPhotoCount: 3,
      totalLocalPhotoCount: 3,
      knownSuggestions: [
        {
          id: "sug-1",
          dismissKey: "face:/archive/003.tif:45:40:paul",
          filePath: "/archive/003.tif",
          filename: "003.tif",
          relativeFolder: "1985",
          modifiedAtUnixMs: 1700000000000,
          faceRegion: {
            id: "sug-1",
            name: "Paul",
            x: 0.45,
            y: 0.4,
            width: 0.16,
            height: 0.16,
            source: "arcface-r100-ane",
          },
          suggestedName: "Paul",
          confidence: 91,
        },
      ],
      unknownClusters: [
        {
          clusterID: "cluster-jeanne",
          distinctPhotoCount: 2,
          averageSimilarityPct: 93,
          faces: [
            {
              id: "f-1",
              dismissKey: "cluster:/archive/001.tif:32:41",
              filePath: "/archive/001.tif",
              filename: "001.tif",
              relativeFolder: "1985",
              modifiedAtUnixMs: 1700000000000,
              faceRegion: {
                id: "f-1",
                name: "",
                x: 0.32,
                y: 0.41,
                width: 0.18,
                height: 0.18,
                source: "arcface-r100-ane",
              },
              similarityPct: 95,
            },
            {
              id: "f-2",
              dismissKey: "cluster:/archive/002.tif:48:39",
              filePath: "/archive/002.tif",
              filename: "002.tif",
              relativeFolder: "1985",
              modifiedAtUnixMs: 1700000000000,
              faceRegion: {
                id: "f-2",
                name: "",
                x: 0.48,
                y: 0.39,
                width: 0.17,
                height: 0.17,
                source: "arcface-r100-ane",
              },
              similarityPct: 91,
            },
          ],
        },
      ],
    };

    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) => {
            const msg = raw as { command: string; payload?: Record<string, unknown> };
            if (msg.command === "analyzeFolderPeople") {
              return JSON.stringify({ ok: true, data: currentAnalysis });
            }
            if (msg.command === "searchContacts") {
              return JSON.stringify({ ok: true, data: ["Jeanne Tremblay"] });
            }
            if (msg.command === "approveFaceSuggestions") {
              const approvals =
                (msg.payload?.approvals as Array<{
                  filePath: string;
                  faceRegion: { name: string };
                }>) ?? [];
              approvedBatches.push(
                approvals.map((a) => ({ filePath: a.filePath, name: a.faceRegion.name })),
              );
              currentAnalysis = { ...currentAnalysis, unknownClusters: [] };
              return JSON.stringify({
                ok: true,
                data: {
                  updatedCount: approvals.length,
                  failedCount: 0,
                  firstError: null,
                  canUndoMetadata: true,
                  updatedItems: [],
                },
              });
            }
            if (msg.command === "dismissAISuggestions") {
              const keys = (msg.payload?.keys as string[]) ?? [];
              dismissedBatches.push(keys);
              currentAnalysis = { ...currentAnalysis, knownSuggestions: [] };
              return JSON.stringify({ ok: true, data: { dismissedCount: keys.length } });
            }
            return JSON.stringify({ ok: true, data: {} });
          },
        },
      },
    };

    const items: MediaMetadataDTO[] = [
      {
        filePath: "/archive/001.tif",
        filename: "001.tif",
        mediaKind: "photo",
        fileSizeBytes: 2048,
        isCloudEvicted: false,
        metadataLoaded: true,
      },
      {
        filePath: "/archive/002.tif",
        filename: "002.tif",
        mediaKind: "photo",
        fileSizeBytes: 2048,
        isCloudEvicted: false,
        metadataLoaded: true,
      },
    ];

    const t = getCatalog("fr");
    const notices: string[] = [];

    render(
      <PeopleClusterBanner
        ruleID="rule-1"
        relativeSubfolderPath={null}
        items={items}
        streamingMetadata={false}
        knownPeopleNames={["Paul"]}
        language="fr"
        t={t}
        variant="compact"
        onQuickLook={() => {}}
        onBatchApplied={(_res, summary) => notices.push(summary)}
        onError={(err) => {
          throw new Error(err);
        }}
      />,
    );

    // 1. Both known suggestion ("Paul ?") and unknown cluster ("Qui est-ce ?") appear automatically
    const whoPill = await screen.findByText("Qui est-ce ?");
    expect(screen.getByText("Paul ?")).toBeTruthy();

    // 2. Click unknown cluster -> type "Jeanne" -> batch assign across both photos
    fireEvent.click(whoPill);
    const input = await screen.findByPlaceholderText(t.peopleClusterNamePlaceholder);
    fireEvent.change(input, { target: { value: "Jeanne" } });
    fireEvent.click(screen.getByText("Identifier en lot (2)"));

    await waitFor(() => {
      expect(approvedBatches.length).toBe(1);
    });
    expect(approvedBatches[0]).toEqual([
      { filePath: "/archive/001.tif", name: "Jeanne" },
      { filePath: "/archive/002.tif", name: "Jeanne" },
    ]);
    expect(notices[0]).toContain("Jeanne");

    // 3. Click known suggestion ("Paul ?") -> click "Pas cette personne" -> persists dismissal key
    fireEvent.click(screen.getByText("Paul ?"));
    fireEvent.click(await screen.findByText(t.peopleClusterNotPersonButton));

    await waitFor(() => {
      expect(dismissedBatches.length).toBe(1);
    });
    expect(dismissedBatches[0]).toEqual(["face:/archive/003.tif:45:40:paul"]);
  });
});
