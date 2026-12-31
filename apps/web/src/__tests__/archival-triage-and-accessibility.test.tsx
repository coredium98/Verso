import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SettingsModal } from "../components/SettingsModal";
import { Sidebar } from "../components/Sidebar";
import { VersoStudio } from "../components/VersoStudio";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import type { AppSnapshot, FolderRuleDTO, MediaMetadataDTO, PreferencesDTO } from "../types/domain";

afterEach(() => {
  cleanup();
  clearAllMediaScopeCaches();
  delete window.webkit;
});

describe("Archival triage flow, accessibility settings, and live startup indexing progress (zero mocks)", () => {
  it("applies metadata, advances to the next photo with Apply & Next, and reuses previous date and place", async () => {
    const appliedBatches: Array<{
      filePaths: string[];
      patch: { exifDateString?: string | null; city?: string | null };
    }> = [];

    const samplePhotos: MediaMetadataDTO[] = [
      {
        filePath: "/archive/1978/001.tif",
        filename: "001.tif",
        mediaKind: "photo",
        fileSizeBytes: 2048,
        relativeFolder: "1978",
        isCloudEvicted: false,
        metadataLoaded: true,
      },
      {
        filePath: "/archive/1978/002.tif",
        filename: "002.tif",
        mediaKind: "photo",
        fileSizeBytes: 2048,
        relativeFolder: "1978",
        isCloudEvicted: false,
        metadataLoaded: true,
      },
    ];

    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) => {
            const msg = raw as { command: string; payload?: Record<string, unknown> };
            if (msg.command === "findEventPlace") {
              return JSON.stringify({ ok: true, data: null });
            }
            if (msg.command === "listFolderMedia") {
              return JSON.stringify({ ok: true, data: samplePhotos });
            }
            if (msg.command === "analyzeFolderPeople") {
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
            if (msg.command === "analyzeFolderScans") {
              return JSON.stringify({
                ok: true,
                data: { insights: {}, duplicateGroups: [], dismissedKeys: [] },
              });
            }
            if (msg.command === "applyMetadataBatch") {
              const filePaths = (msg.payload?.filePaths as string[]) ?? [];
              const patch = (msg.payload?.patch as Record<string, unknown>) ?? {};
              appliedBatches.push({
                filePaths,
                patch: {
                  exifDateString: (patch.exifDateString as string | null) ?? null,
                  city: (patch.city as string | null) ?? null,
                },
              });
              const updatedItems = samplePhotos
                .filter((p) => filePaths.includes(p.filePath))
                .map((p) => ({
                  ...p,
                  captureDateRaw: (patch.exifDateString as string) ?? p.captureDateRaw,
                  city: (patch.city as string) ?? p.city,
                }));
              return JSON.stringify({
                ok: true,
                data: {
                  updatedCount: filePaths.length,
                  failedCount: 0,
                  firstError: null,
                  canUndoMetadata: true,
                  updatedItems,
                },
              });
            }
            // The online search starts when the test is slower than the pause before it.
            if (msg.command === "searchPlaces") {
              return JSON.stringify({ ok: true, data: [] });
            }
            return JSON.stringify({ ok: true, data: {} });
          },
        },
      },
    };

    const rule: FolderRuleDTO = {
      id: "rule-arch",
      folderPath: "/archive",
      folderName: "Archives",
      isEnabled: true,
      targetMode: "subfolders",
      customPrefix: "",
      effectiveDirectPrefix: "Archives",
      separator: "-",
      zeroPadDigits: 1,
      counterScope: "perPrefix",
      mediaFilter: "photosAndVideos",
      lowercaseExtension: false,
      includeNestedSubfolders: true,
      knownPrefixes: [],
      directNextSequencePreview: "Archives-1",
      discoveredSubfolders: [],
    };

    const t = getCatalog("fr");

    render(
      <VersoStudio
        rule={rule}
        albums={[]}
        lives={{ birthYears: {}, deathYears: {} }}
        selectedSubfolderPath="1978"
        onSelectSubfolderPath={() => {}}
        viewMode="gallery"
        onChangeViewMode={() => {}}
        language="fr"
        t={t}
        onQuickLook={() => {}}
        runCommand={async () => null}
        onStatusNotice={() => {}}
        onError={(err) => {
          throw new Error(err);
        }}
      />,
    );

    const heroImg = await screen.findByAltText("001.tif");
    fireEvent.click(heroImg);

    const dateInput = (await screen.findByPlaceholderText(
      t.studioDateInputPlaceholder,
    )) as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "juillet 1978" } });

    const placeInput = screen.getByPlaceholderText(t.studioPlacePlaceholder) as HTMLInputElement;
    fireEvent.change(placeInput, { target: { value: "Montréal" } });

    fireEvent.click(screen.getByTestId("studio-apply-next-btn"));

    await waitFor(() => {
      expect(appliedBatches.length).toBe(1);
    });
    expect(appliedBatches[0].filePaths).toEqual(["/archive/1978/001.tif"]);
    expect(appliedBatches[0].patch.exifDateString).toContain("1978:07");

    // Automatically advanced to 002.tif and exposed the "Reuse previous date & place" button
    const reuseBtn = await screen.findByTestId("studio-reuse-prev-btn");
    expect(screen.getAllByText("002.tif").length).toBeGreaterThanOrEqual(1);

    fireEvent.click(reuseBtn);
    expect(dateInput.value).toBe("juillet 1978");
    expect(placeInput.value).toBe("Montréal");
  });

  it("toggles Large Text + High Contrast in Settings and displays pausable AI progress in Sidebar", () => {
    const t = getCatalog("fr");
    const changes: Partial<PreferencesDTO>[] = [];
    const pauseEvents: boolean[] = [];

    const snapshot: AppSnapshot = {
      version: "1.1.0",
      isGloballyPaused: false,
      launchAtLoginEnabled: false,
      showMenuBarExtra: true,
      uiLanguage: "fr",
      preferences: {
        appearance: "system",
        textScale: "normal",
        highContrast: false,
        checksForUpdates: true,
      },
      rules: [],
      albums: [],
      birthYears: {},
      deathYears: {},
      recentActivity: [],
      undoableCount: 0,
    };

    render(
      <div>
        <Sidebar
          width={248}
          snapshot={snapshot}
          t={t}
          selectedRuleID={null}
          selectedAlbumID={null}
          onSelectAlbum={() => {}}
          onAlbumContextMenu={() => {}}
          selectedSubfolderPath={null}
          hasUpdateAvailable={false}
          aiProgress={{
            isIndexing: true,
            isPaused: false,
            processedCount: 142,
            totalCount: 502,
            currentFilename: "Vacance-1985-001.tif",
          }}
          onToggleAIIndexPaused={(paused) => pauseEvents.push(paused)}
          onSelectRule={() => {}}
          onSelectSubfolder={() => {}}
          onRuleContextMenu={() => {}}
          onAddFolder={() => {}}
          onToggleGlobalPause={() => {}}
          onOpenSettings={() => {}}
        />
        <SettingsModal
          t={t}
          language="fr"
          preferences={{
            appearance: "system",
            textScale: "normal",
            highContrast: false,
            checksForUpdates: true,
          }}
          showMenuBarExtra={true}
          launchAtLogin={false}
          updateState={null}
          checkingUpdate={false}
          onChangeLanguage={() => {}}
          onChangePreferences={(change) => changes.push(change)}
          onToggleShowMenuBarExtra={() => {}}
          onToggleLaunchAtLogin={() => {}}
          onCheckUpdatesNow={() => {}}
          onClose={() => {}}
        />
      </div>,
    );

    expect(screen.getByTestId("sidebar-ai-progress").textContent).toContain("142 / 502");
    fireEvent.click(screen.getByTestId("sidebar-ai-pause-btn"));
    expect(pauseEvents).toEqual([true]);

    fireEvent.click(screen.getByTestId("text-scale-large"));
    fireEvent.click(screen.getByTestId("high-contrast-switch"));
    expect(changes).toEqual([{ textScale: "large" }, { highContrast: true }]);
  });
});
