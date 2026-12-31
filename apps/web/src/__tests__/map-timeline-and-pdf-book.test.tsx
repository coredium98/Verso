import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FolderOverview } from "../components/FolderOverview";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import type {
  FolderRuleDTO,
  MediaMetadataDTO,
  MediaMetadataPatchDTO,
  SouvenirBookPayloadDTO,
} from "../types/domain";

afterEach(() => {
  cleanup();
  clearAllMediaScopeCaches();
  delete window.webkit;
});

describe("FolderOverview side-panel editing, Loupe editor, and Apple-editorial PDF Book export (zero mocks)", () => {
  it("renders map/timeline, exports themed PDF book, and allows live side-panel + Loupe editing inside person drilldown", async () => {
    const exportedBooks: SouvenirBookPayloadDTO[] = [];
    const appliedBatches: Array<{ filePaths: string[]; patch: MediaMetadataPatchDTO }> = [];

    const photos: MediaMetadataDTO[] = [
      {
        filePath: "/archive/1978/montreal.tif",
        filename: "montreal.tif",
        mediaKind: "photo",
        fileSizeBytes: 2048,
        captureDateRaw: "1978:07:12 12:00:00",
        city: "Montréal",
        country: "Canada",
        gps: { latitude: 45.5017, longitude: -73.5673 },
        caption: "Visite en famille",
        people: ["Jeanne"],
        isCloudEvicted: false,
        metadataLoaded: true,
      },
      {
        filePath: "/archive/1995/paris.tif",
        filename: "paris.tif",
        mediaKind: "photo",
        fileSizeBytes: 2048,
        captureDateRaw: "1995:08:03 12:00:00",
        city: "Paris",
        country: "France",
        gps: { latitude: 48.8566, longitude: 2.3522 },
        people: ["Jeanne"],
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
              return JSON.stringify({ ok: true, data: photos });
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
            if (msg.command === "findEvents") {
              return JSON.stringify({
                ok: true,
                data: { groups: [], unclearFolders: [], keyPhotos: [] },
              });
            }
            if (msg.command === "findBirthYears") {
              return JSON.stringify({ ok: true, data: { people: [], unknown: [], canAsk: false } });
            }
            if (msg.command === "findPrintedDates") {
              return JSON.stringify({ ok: true, data: [] });
            }
            if (msg.command === "analyzeFolderScans") {
              return JSON.stringify({
                ok: true,
                data: { insights: {}, duplicateGroups: [], dismissedKeys: [] },
              });
            }
            if (msg.command === "applyMetadataBatch") {
              const p = msg.payload as { filePaths: string[]; patch: MediaMetadataPatchDTO };
              appliedBatches.push(p);
              const updatedItems = photos
                .filter((ph) => p.filePaths.includes(ph.filePath))
                .map((ph) => ({
                  ...ph,
                  caption: p.patch.caption ?? ph.caption,
                  captureDateRaw: p.patch.exifDateString ?? ph.captureDateRaw,
                }));
              return JSON.stringify({
                ok: true,
                data: {
                  updatedCount: updatedItems.length,
                  failedCount: 0,
                  firstError: null,
                  canUndoMetadata: true,
                  updatedItems,
                },
              });
            }
            if (msg.command === "exportSouvenirBookPdf") {
              exportedBooks.push(msg.payload as unknown as SouvenirBookPayloadDTO);
              return JSON.stringify({
                ok: true,
                data: {
                  outputPath: "/tmp/album.pdf",
                  pageCount: 2,
                  photoCount: 2,
                  cancelled: false,
                },
              });
            }
            return JSON.stringify({ ok: true, data: {} });
          },
        },
      },
    };

    const rule: FolderRuleDTO = {
      id: "rule-map",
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

    const notices: string[] = [];
    const t = getCatalog("fr");

    render(
      <FolderOverview
        rule={rule}
        albums={[]}
        lives={{ birthYears: {}, deathYears: {} }}
        selectedSubfolderPath={null}
        viewMode="gallery"
        language="fr"
        t={t}
        onQuickLook={() => {}}
        onOpenStudio={() => {}}
        runCommand={async () => null}
        onStatusNotice={(m) => notices.push(m)}
        onError={(err) => {
          throw new Error(err);
        }}
      />,
    );

    // 1. Offline SVG map and Decade timeline appear from loaded metadata
    await screen.findByTestId("offline-geo-map");
    expect(screen.getByTestId("overview-decade-timeline")).toBeTruthy();
    expect(screen.getByTestId("decade-pill-1970")).toBeTruthy();
    expect(screen.getByTestId("decade-pill-1990")).toBeTruthy();

    // 2. Open Apple-editorial PDF Souvenir Book dialog, pick Museum Dark theme & Mosaic layout
    fireEvent.click(screen.getByTestId("overview-export-book-btn"));
    const titleInput = (await screen.findByTestId("book-title-input")) as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: "Souvenirs 1978-1995" } });
    fireEvent.click(screen.getByTestId("book-theme-museumDark"));
    fireEvent.click(screen.getByTestId("book-layout-mosaicGrid"));
    fireEvent.click(screen.getByTestId("book-export-confirm-btn"));

    await waitFor(() => {
      expect(exportedBooks.length).toBe(1);
    });
    expect(exportedBooks[0].title).toBe("Souvenirs 1978-1995");
    expect(exportedBooks[0].theme).toBe("museumDark");
    expect(exportedBooks[0].layout).toBe("mosaicGrid");
    expect(exportedBooks[0].sortChronologically).toBe(true);
    expect(exportedBooks[0].language).toBe("fr");
    expect(exportedBooks[0].filePaths.length).toBe(2);
    expect(notices[0]).toContain("Album PDF");

    // 3. Click Jeanne person card -> enters drilldown WITH embedded VersoStudio side inspector
    fireEvent.click(screen.getByText("Jeanne"));
    await screen.findByTestId("overview-drilldown-studio");

    // 4. Single-click the photo inside Jeanne's drilldown -> selects into right side inspector with preview
    const heroPhoto = await screen.findByAltText("montreal.tif");
    fireEvent.click(heroPhoto);
    const previewBtn = await screen.findByTestId("studio-inspector-preview-btn");

    // 5. Open Loupe lightbox from inspector preview -> side editor drawer is open next to full photo
    fireEvent.click(previewBtn);
    await screen.findByTestId("loupe-inspector-panel");
    const storyInput = screen.getByTestId("loupe-story-input") as HTMLTextAreaElement;
    fireEvent.change(storyInput, { target: { value: "Souvenir inoubliable à Montréal" } });
    fireEvent.click(screen.getByTestId("loupe-apply-btn"));

    await waitFor(() => {
      expect(appliedBatches.length).toBe(1);
    });
    expect(appliedBatches[0].filePaths).toEqual(["/archive/1978/montreal.tif"]);
    expect(appliedBatches[0].patch.caption).toBe("Souvenir inoubliable à Montréal");
  });
});
