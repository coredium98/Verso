import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ExportBookDialog } from "../components/ExportBookDialog";
import { FolderOverview } from "../components/FolderOverview";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import type { SouvenirBookPayloadDTO } from "../types/domain";
import { forgetAllDrafts } from "../utils/draftStorage";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");
const files = ["1978/montreal.jpg", "1995/paris.jpg"];

let archive: Archive;

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  forgetAllDrafts();
  await archive?.close();
});

/** Jeanne in two cities, seventeen years apart. */
async function openTravels() {
  archive = await openArchive(files);
  await archive.call("setGlobalPause", { paused: true });
  await archive.write("1978/montreal.jpg", {
    exifDateString: "1978:07:12 12:00:00",
    city: "Montréal",
    country: "Canada",
    gps: { latitude: 45.5017, longitude: -73.5673 },
    caption: "Visite en famille",
    people: ["Jeanne"],
  });
  await archive.write("1995/paris.jpg", {
    exifDateString: "1995:08:03 12:00:00",
    city: "Paris",
    country: "France",
    gps: { latitude: 48.8566, longitude: 2.3522 },
    people: ["Jeanne"],
  });
}

describe("FolderOverview side-panel editing, Loupe editor, and Apple-editorial PDF Book export (zero mocks)", () => {
  it("renders map/timeline and allows live side-panel + Loupe editing inside person drilldown", async () => {
    await openTravels();
    const paris = await archive.photo("1995/paris.jpg");
    const { rules } = await archive.call("getSnapshot", {});
    const errors: string[] = [];
    render(
      <FolderOverview
        rule={rules[0]}
        albums={[]}
        lives={{ birthYears: {}, deathYears: {} }}
        selectedSubfolderPath={null}
        viewMode="gallery"
        language="fr"
        t={t}
        onQuickLook={() => {}}
        onOpenStudio={() => {}}
        runCommand={async () => null}
        onStatusNotice={() => {}}
        onError={(message) => errors.push(message)}
      />,
    );

    // 1. Offline SVG map and Decade timeline appear from loaded metadata
    await screen.findByTestId("offline-geo-map");
    expect(screen.getByTestId("overview-decade-timeline")).toBeTruthy();
    expect(screen.getByTestId("decade-pill-1970")).toBeTruthy();
    expect(screen.getByTestId("decade-pill-1990")).toBeTruthy();

    // 2. The PDF book is offered for both photos. Its export asks the system where to save.
    fireEvent.click(screen.getByTestId("overview-export-book-btn"));
    await screen.findByText(`${t.exportBookTitle} (2)`);
    fireEvent.click(screen.getByRole("button", { name: t.cancelAction }));

    // 3. Click Jeanne person card -> enters drilldown WITH embedded VersoStudio side inspector
    fireEvent.click(screen.getByText("Jeanne"));
    await screen.findByTestId("overview-drilldown-studio");

    // 4. Single-click the photo inside Jeanne's drilldown -> selects into right side inspector with preview
    fireEvent.click(await screen.findByAltText("montreal.jpg"));

    // 5. Open Loupe lightbox from inspector preview -> side editor drawer is open next to full photo
    fireEvent.click(await screen.findByTestId("studio-inspector-preview-btn"));
    await screen.findByTestId("loupe-inspector-panel");
    const caption = "Souvenir inoubliable à Montréal";
    fireEvent.change(screen.getByTestId("loupe-story-input"), { target: { value: caption } });
    fireEvent.click(screen.getByTestId("loupe-apply-btn"));

    await waitFor(async () =>
      expect(await archive.photo("1978/montreal.jpg")).toMatchObject({
        caption,
        captureDateRaw: "1978:07:12 12:00:00",
        city: "Montréal",
        people: ["Jeanne"],
      }),
    );
    expect(await archive.photo("1995/paris.jpg")).toEqual(paris);
    expect(errors).toEqual([]);
  });

  it("makes a PDF book with the chosen title, theme and layout", async () => {
    await openTravels();
    const chosen: Array<Omit<SouvenirBookPayloadDTO, "filePaths">> = [];
    render(
      <ExportBookDialog
        defaultTitle="Archive"
        photoCount={2}
        exporting={false}
        t={t}
        onConfirm={(options) => chosen.push(options)}
        onClose={() => {}}
      />,
    );
    fireEvent.change(screen.getByTestId("book-title-input"), {
      target: { value: "Souvenirs 1978-1995" },
    });
    fireEvent.click(screen.getByTestId("book-theme-museumDark"));
    fireEvent.click(screen.getByTestId("book-layout-mosaicGrid"));
    fireEvent.click(screen.getByTestId("book-export-confirm-btn"));
    expect(chosen).toEqual([
      {
        title: "Souvenirs 1978-1995",
        subtitle: "",
        theme: "museumDark",
        layout: "mosaicGrid",
        sortChronologically: true,
      },
    ]);

    const filePaths = await archive.pathsOf(files);
    // With a place for the file, the engine asks nothing to the system.
    const outputPath = filePaths[0].replace(/jpg$/, "pdf");
    const book = { ...chosen[0], filePaths, language: "fr" as const, outputPath };
    expect(await archive.call("exportSouvenirBookPdf", book)).toMatchObject({
      outputPath,
      photoCount: 2,
      cancelled: false,
    });
  });
});
