import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PhotoRestorationModal } from "../components/PhotoRestorationModal";
import { getCatalog } from "../i18n";
import type { SaveRestoredCopyResultDTO } from "../types/domain";
import { colorCastLabel } from "../utils/colorCast";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");

let archive: Archive;

afterEach(async () => {
  cleanup();
  await archive?.close();
});

describe("PhotoRestorationModal before/after preview and non-destructive save (zero mocks)", () => {
  it("shows the effect of the strength, then saves a restored copy without touching the master", async () => {
    archive = await openArchive(["1974/tirage.jpg"]);
    await archive.call("setGlobalPause", { paused: true });
    const photo = await archive.photo("1974/tirage.jpg");
    const previewAt = (strength: number) =>
      archive.call("previewPhotoRestoration", { filePath: photo.filePath, strength });
    const master = (await previewAt(0)).beforeDataUrl;
    const savedResults: SaveRestoredCopyResultDTO[] = [];
    const errors: string[] = [];
    render(
      <PhotoRestorationModal
        photo={photo}
        t={t}
        onClose={() => {}}
        onSavedCopy={(res) => savedResults.push(res)}
        onError={(message) => errors.push(message)}
      />,
    );

    // The pictures of the tests are gray.
    const badge = await screen.findByTestId("restore-cast-badge");
    expect(badge.textContent).toBe(t.restoreCastNeutral);
    const shown = (label: string) => screen.getByAltText(label).getAttribute("src");
    expect(shown(t.restoreBeforeLabel)).toBe(master);

    const { afterDataUrl: stronger } = await previewAt(0.9);
    expect(shown(t.restoreAfterLabel)).not.toBe(stronger);
    fireEvent.change(screen.getByTestId("restore-strength-slider"), { target: { value: "90" } });
    await waitFor(() => expect(shown(t.restoreAfterLabel)).toBe(stronger));

    const save = screen.getByTestId<HTMLButtonElement>("restore-save-copy-btn");
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(savedResults).toHaveLength(1));
    expect((await archive.names()).sort()).toEqual([
      "1974/tirage.jpg",
      "1974/tirage_restaurée.jpg",
    ]);
    const copy = await archive.photo("1974/tirage_restaurée.jpg");
    expect(savedResults[0].masterPreserved).toBe(true);
    expect(savedResults[0].outputPath.normalize("NFC")).toBe(copy.filePath.normalize("NFC"));
    expect(await archive.photo("1974/tirage.jpg")).toEqual(photo);
    expect((await previewAt(0)).beforeDataUrl).toBe(master);
    expect(errors).toEqual([]);
  });

  it("does not offer to restore again a photo that has its copy", async () => {
    archive = await openArchive(["1974/tirage.jpg"]);
    await archive.call("setGlobalPause", { paused: true });
    await archive.saveAnalysis("1974/tirage.jpg", { colorCast: "faded" });
    const photo = await archive.photo("1974/tirage.jpg");
    const { rules } = await archive.call("getSnapshot", {});
    const request = { ruleID: rules[0].id, relativeSubfolderPath: null, kept: [] };
    const faded = async () => (await archive.call("findFolderTodo", request)).faded;
    expect((await faded()).map(({ filePath }) => filePath)).toEqual([photo.filePath]);
    await archive.call("saveRestoredPhotoCopy", { filePath: photo.filePath, strength: 0.5 });
    expect(await faded()).toEqual([]);
  });

  it("names what time did to the colors", () => {
    expect(["warm_yellow", "magenta", "faded", "neutral"].map((c) => colorCastLabel(c, t))).toEqual(
      [t.restoreCastWarmYellow, t.restoreCastMagenta, t.restoreCastFaded, t.restoreCastNeutral],
    );
  });
});
