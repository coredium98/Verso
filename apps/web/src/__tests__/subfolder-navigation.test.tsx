import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PeopleClusterBanner } from "../components/PeopleClusterBanner";
import { clearAllMediaScopeCaches, useFolderMedia } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import type { MediaMetadataDTO, PeopleAnalysisDTO } from "../types/domain";

afterEach(() => {
  cleanup();
  clearAllMediaScopeCaches();
  delete window.webkit;
});

function FolderMediaProbe({
  ruleID,
  subfolderPath,
}: {
  ruleID: string;
  subfolderPath: string | null;
}) {
  const { items, loading } = useFolderMedia(ruleID, subfolderPath, (err) => {
    throw new Error(err);
  });
  return (
    <div>
      <span data-testid="probe-scope">{subfolderPath ?? "ROOT"}</span>
      <span data-testid="probe-loading">{loading ? "loading" : "ready"}</span>
      <ul data-testid="probe-files">
        {items.map((item) => (
          <li key={item.filePath}>{item.filename}</li>
        ))}
      </ul>
    </div>
  );
}

describe("Subfolder navigation responsiveness & startup-only face indexing (zero mocks)", () => {
  it("clears stale subfolder items synchronously on the first frame when navigating between subfolders", async () => {
    const secondSubfolderDeferred: { resolve?: (items: MediaMetadataDTO[]) => void } = {};

    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) => {
            const msg = raw as {
              command: string;
              payload?: { relativeSubfolderPath?: string | null };
            };
            if (msg.command === "listFolderMedia") {
              if (msg.payload?.relativeSubfolderPath === "1980s/1980 - Vacance") {
                return JSON.stringify({
                  ok: true,
                  data: [
                    {
                      filePath: "/archive/1980s/1980 - Vacance/Vacance-001.tif",
                      filename: "Vacance-001.tif",
                      mediaKind: "photo",
                      fileSizeBytes: 1024,
                      isCloudEvicted: false,
                      metadataLoaded: true,
                    },
                  ],
                });
              }
              if (msg.payload?.relativeSubfolderPath === "1990s/1995 - Ete") {
                const items = await new Promise<MediaMetadataDTO[]>((resolve) => {
                  secondSubfolderDeferred.resolve = resolve;
                });
                return JSON.stringify({ ok: true, data: items });
              }
            }
            return JSON.stringify({ ok: true, data: [] });
          },
        },
      },
    };

    const { rerender } = render(
      <FolderMediaProbe ruleID="rule-1" subfolderPath="1980s/1980 - Vacance" />,
    );

    await waitFor(() => {
      expect(screen.getByText("Vacance-001.tif")).toBeTruthy();
    });

    // Switch subfolder to 1995: old 1980 items MUST disappear immediately before async IPC resolves
    rerender(<FolderMediaProbe ruleID="rule-1" subfolderPath="1990s/1995 - Ete" />);
    expect(screen.getByTestId("probe-scope").textContent).toBe("1990s/1995 - Ete");
    expect(screen.queryByText("Vacance-001.tif")).toBeNull();
    expect(screen.getByTestId("probe-loading").textContent).toBe("loading");

    // Resolve 1995 subfolder items
    secondSubfolderDeferred.resolve?.([
      {
        filePath: "/archive/1990s/1995 - Ete/Ete-001.tif",
        filename: "Ete-001.tif",
        mediaKind: "photo",
        fileSizeBytes: 2048,
        isCloudEvicted: false,
        metadataLoaded: true,
      },
    ]);

    await waitFor(() => {
      expect(screen.getByText("Ete-001.tif")).toBeTruthy();
    });
    expect(screen.getByTestId("probe-loading").textContent).toBe("ready");
  });

  it("queries SQLite read-only (forceIndex: false) without flashing layout-shifting banner during subfolder navigation, and sends forceIndex: true only on manual refresh", async () => {
    const peoplePayloads: Array<{
      relativeSubfolderPath?: string | null;
      forceIndex?: boolean;
    }> = [];

    const emptyAnalysis: PeopleAnalysisDTO = {
      engineName: "arcface-r100-ane",
      isBiometricModelLoaded: true,
      indexedPhotoCount: 1,
      totalLocalPhotoCount: 1,
      knownSuggestions: [],
      unknownClusters: [],
    };

    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) => {
            const msg = raw as {
              command: string;
              payload?: { relativeSubfolderPath?: string | null; forceIndex?: boolean };
            };
            if (msg.command === "analyzeFolderPeople") {
              peoplePayloads.push(msg.payload ?? {});
              return JSON.stringify({ ok: true, data: emptyAnalysis });
            }
            return JSON.stringify({ ok: true, data: {} });
          },
        },
      },
    };

    const t = getCatalog("fr");
    const sampleItems: MediaMetadataDTO[] = [
      {
        filePath: "/archive/1995/001.tif",
        filename: "001.tif",
        mediaKind: "photo",
        fileSizeBytes: 2048,
        isCloudEvicted: false,
        metadataLoaded: true,
      },
    ];

    const { container, rerender } = render(
      <PeopleClusterBanner
        ruleID="rule-1"
        relativeSubfolderPath="1995"
        items={sampleItems}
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

    // Compact mode must NOT mount an indexing banner while fetching empty clusters (zero vertical layout shift)
    expect(container.firstChild).toBeNull();

    await waitFor(() => {
      expect(peoplePayloads.length).toBe(1);
    });
    expect(peoplePayloads[0]).toEqual({
      ruleID: "rule-1",
      relativeSubfolderPath: "1995",
      forceIndex: false,
    });

    // In Overview section variant, clicking "Actualiser" explicitly passes forceIndex: true
    rerender(
      <PeopleClusterBanner
        ruleID="rule-1"
        relativeSubfolderPath="1995"
        items={sampleItems}
        streamingMetadata={false}
        knownPeopleNames={[]}
        language="fr"
        t={t}
        variant="section"
        onQuickLook={() => {}}
        onBatchApplied={() => {}}
        onError={(err) => {
          throw new Error(err);
        }}
      />,
    );

    const rescanBtn = await screen.findByText(t.peopleClusterRescanButton);
    await waitFor(() => {
      expect((rescanBtn as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(rescanBtn);

    await waitFor(() => {
      expect(peoplePayloads.some((p) => p.forceIndex === true)).toBe(true);
    });
  });
});
