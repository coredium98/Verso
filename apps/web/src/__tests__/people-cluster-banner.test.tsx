import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PeopleClusterBanner } from "../components/PeopleClusterBanner";
import { getCatalog } from "../i18n";
import type { MediaMetadataDTO, PeopleAnalysisDTO } from "../types/domain";
import {
  buildFaceTileGroups,
  leafFolderLabel,
  middleTruncateFilename,
} from "../utils/faceClusterDisplay";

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

  it("middle-truncates long scan filenames without hiding trailing frame numbers or copy suffixes", () => {
    const names = [
      "256368 - Mariage Papa et Maman -  040.tif",
      "256368 - Mariage Papa et Maman -  040 copy.tif",
      "256368 - Mariage Papa et Maman -  047.tif",
      "256368 - Mariage Papa et Maman -  047 copy.tif",
    ];
    const truncated = names.map((n) => middleTruncateFilename(n, 18));
    expect(new Set(truncated).size).toBe(4);
    expect(truncated[0]).toContain("040.tif");
    expect(truncated[1]).toContain("040 copy.tif");
    expect(truncated[2]).toContain("047.tif");
    expect(truncated[3]).toContain("047 copy.tif");
    expect(leafFolderLabel("2000s/2000 - Mariage Papa et Maman/Mariage Julie copy")).toBe(
      "Mariage Julie copy",
    );
  });

  it("groups visual duplicate face copies by default with a stack badge and lets the user expand all files with filenames and subfolders", async () => {
    const approvedBatches: Array<Array<{ filePath: string; name: string }>> = [];
    const dupGroup = "vdup-/archive/2000 - Mariage/256368 - Mariage - 040.tif";

    const duplicateFaces = [
      {
        id: "f-040-copy",
        dismissKey: "cluster:040-copy",
        filePath: "/archive/2000 - Mariage/Mariage Julie copy/256368 - Mariage - 040 copy.tif",
        filename: "256368 - Mariage - 040 copy.tif",
        relativeFolder: "2000s/2000 - Mariage/Mariage Julie copy",
        modifiedAtUnixMs: 1700000000000,
        faceRegion: {
          id: "f-040-copy",
          name: "",
          x: 0.29,
          y: 0.33,
          width: 0.07,
          height: 0.11,
          source: "arcface-r100-ane",
        },
        similarityPct: 99,
        visualDuplicateGroupID: dupGroup,
      },
      {
        id: "f-040",
        dismissKey: "cluster:040",
        filePath: "/archive/2000 - Mariage/256368 - Mariage - 040.tif",
        filename: "256368 - Mariage - 040.tif",
        relativeFolder: "2000s/2000 - Mariage",
        modifiedAtUnixMs: 1700000000000,
        faceRegion: {
          id: "f-040",
          name: "",
          x: 0.29,
          y: 0.33,
          width: 0.07,
          height: 0.11,
          source: "arcface-r100-ane",
        },
        similarityPct: 99,
        visualDuplicateGroupID: dupGroup,
      },
      {
        id: "f-047",
        dismissKey: "cluster:047",
        filePath: "/archive/2000 - Mariage/256368 - Mariage - 047.tif",
        filename: "256368 - Mariage - 047.tif",
        relativeFolder: "2000s/2000 - Mariage",
        modifiedAtUnixMs: 1700000000000,
        faceRegion: {
          id: "f-047",
          name: "",
          x: 0.29,
          y: 0.35,
          width: 0.07,
          height: 0.11,
          source: "arcface-r100-ane",
        },
        similarityPct: 99,
        visualDuplicateGroupID: dupGroup,
      },
      {
        id: "f-047-copy",
        dismissKey: "cluster:047-copy",
        filePath: "/archive/2000 - Mariage/Mariage Julie copy/256368 - Mariage - 047 copy.tif",
        filename: "256368 - Mariage - 047 copy.tif",
        relativeFolder: "2000s/2000 - Mariage/Mariage Julie copy",
        modifiedAtUnixMs: 1700000000000,
        faceRegion: {
          id: "f-047-copy",
          name: "",
          x: 0.29,
          y: 0.35,
          width: 0.07,
          height: 0.11,
          source: "arcface-r100-ane",
        },
        similarityPct: 99,
        visualDuplicateGroupID: dupGroup,
      },
    ];

    // Primary representative is promoted to the shallowest non-copy original
    const builtGroups = buildFaceTileGroups(duplicateFaces);
    expect(builtGroups.length).toBe(1);
    expect(builtGroups[0]?.primary.id).toBe("f-040");

    const analysis: PeopleAnalysisDTO = {
      engineName: "arcface-r100-ane",
      isBiometricModelLoaded: true,
      indexedPhotoCount: 4,
      totalLocalPhotoCount: 4,
      knownSuggestions: [],
      unknownClusters: [
        {
          clusterID: "cluster-dup-4",
          distinctPhotoCount: 4,
          averageSimilarityPct: 99,
          faces: duplicateFaces,
        },
      ],
    };

    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) => {
            const msg = raw as { command: string; payload?: Record<string, unknown> };
            if (msg.command === "analyzeFolderPeople") {
              return JSON.stringify({ ok: true, data: analysis });
            }
            if (msg.command === "searchContacts") {
              return JSON.stringify({ ok: true, data: [] });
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
            return JSON.stringify({ ok: true, data: {} });
          },
        },
      },
    };

    const items: MediaMetadataDTO[] = duplicateFaces.map((f) => ({
      filePath: f.filePath,
      filename: f.filename,
      mediaKind: "photo",
      fileSizeBytes: 2048,
      isCloudEvicted: false,
      metadataLoaded: true,
    }));

    const t = getCatalog("fr");

    render(
      <PeopleClusterBanner
        ruleID="rule-1"
        relativeSubfolderPath={null}
        items={items}
        streamingMetadata={false}
        knownPeopleNames={[]}
        language="fr"
        t={t}
        variant="compact"
        onQuickLook={() => {}}
        onBatchApplied={() => {}}
        onError={(err) => {
          throw new Error(err);
        }}
      />,
    );

    const whoPill = await screen.findByText("Qui est-ce ?");
    // Pill badge displays 1 unique photo (not 4 duplicate files)
    expect(whoPill.closest("button")?.querySelector(".people-cluster-badge")?.textContent).toBe(
      "1",
    );

    fireEvent.click(whoPill);

    // Collapsed default: 1 stacked tile with x4 badge + duplicate copies notice bar
    expect(await screen.findByTestId("people-cluster-dup-bar")).toBeTruthy();
    expect(screen.getByText("3 copies en doublon regroupées (4 fichiers au total)")).toBeTruthy();
    const stackBadge = screen.getByTestId("face-tile-stack-badge");
    expect(stackBadge.textContent).toBe("×4");
    expect(screen.getAllByRole("checkbox").length).toBe(1);

    // Expand all 4 files via the stack badge -> shows all 4 checkboxes, leaf subfolders, and Doublon pills
    fireEvent.click(stackBadge);
    expect(screen.getAllByRole("checkbox").length).toBe(4);
    expect(screen.getAllByText("Mariage Julie copy").length).toBe(2);
    expect(screen.getAllByText("2000 - Mariage").length).toBe(2);
    expect(screen.getAllByText("Doublon").length).toBe(4);

    // Uncheck the two copy files and batch-identify only the 2 original scans
    fireEvent.click(screen.getByLabelText("256368 - Mariage - 040 copy.tif"));
    fireEvent.click(screen.getByLabelText("256368 - Mariage - 047 copy.tif"));

    const input = screen.getByPlaceholderText(t.peopleClusterNamePlaceholder);
    fireEvent.change(input, { target: { value: "Julie" } });
    fireEvent.click(screen.getByText("Identifier en lot (2)"));

    await waitFor(() => {
      expect(approvedBatches.length).toBe(1);
    });
    expect(approvedBatches[0]).toEqual([
      { filePath: "/archive/2000 - Mariage/256368 - Mariage - 040.tif", name: "Julie" },
      { filePath: "/archive/2000 - Mariage/256368 - Mariage - 047.tif", name: "Julie" },
    ]);
  });
});
