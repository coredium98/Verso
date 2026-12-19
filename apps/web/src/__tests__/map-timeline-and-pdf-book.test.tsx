import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FolderOverview } from "../components/FolderOverview";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import type { FolderRuleDTO, MediaMetadataDTO, SouvenirBookPayloadDTO } from "../types/domain";

afterEach(() => {
  cleanup();
  clearAllMediaScopeCaches();
  delete window.webkit;
});

describe("OfflineGeoMap, Decade Timeline, and Souvenir PDF Book export (zero mocks)", () => {
  it("renders offline GPS pins, filters by decade, and invokes exportSouvenirBookPdf", async () => {
    const exportedBooks: SouvenirBookPayloadDTO[] = [];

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
        isCloudEvicted: false,
        metadataLoaded: true,
      },
    ];

    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) => {
            const msg = raw as { command: string; payload?: Record<string, unknown> };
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
            if (msg.command === "analyzeFolderScans") {
              return JSON.stringify({ ok: true, data: { insights: {}, duplicateGroups: [] } });
            }
            if (msg.command === "exportSouvenirBookPdf") {
              exportedBooks.push(msg.payload as unknown as SouvenirBookPayloadDTO);
              return JSON.stringify({
                ok: true,
                data: {
                  outputPath: "/tmp/album.pdf",
                  pageCount: 3,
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
        selectedSubfolderPath={null}
        language="fr"
        t={t}
        onQuickLook={() => {}}
        onOpenStudio={() => {}}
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

    // 2. Open PDF Souvenir Book dialog and export
    fireEvent.click(screen.getByTestId("overview-export-book-btn"));
    const titleInput = (await screen.findByTestId("book-title-input")) as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: "Souvenirs 1978-1995" } });
    fireEvent.change(screen.getByTestId("book-layout-select"), { target: { value: "twoPerPage" } });
    fireEvent.click(screen.getByTestId("book-export-confirm-btn"));

    await waitFor(() => {
      expect(exportedBooks.length).toBe(1);
    });
    expect(exportedBooks[0].title).toBe("Souvenirs 1978-1995");
    expect(exportedBooks[0].layout).toBe("twoPerPage");
    expect(exportedBooks[0].filePaths.length).toBe(2);
    expect(notices[0]).toContain("Album PDF");

    // 3. Click 1970s decade pill -> enters drilldown showing 1970s
    fireEvent.click(screen.getByTestId("decade-pill-1970"));
    expect(await screen.findByText("1970s")).toBeTruthy();
  });
});
