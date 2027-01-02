import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { frCatalog as t } from "../i18n/fr";
import type { PlaceSuggestionDTO } from "../types/domain";
import { buildPatch, NO_PLACE } from "../utils/photoDraft";
import { openArchive, type Archive } from "./archive";

let archive: Archive;
afterEach(() => archive.close());

const nothing = { date: "", place: NO_PLACE, people: "", caption: "" };

describe("details that the photos already have", () => {
  it("keeps the people already named, and takes the venue of the previous town away", async () => {
    archive = await openArchive(["1978/a.jpg", "1978/b.jpg"]);
    await archive.write("1978/a.jpg", { people: ["Paul"], city: "Paris", sublocation: "Louvre" });
    await archive.write("1978/b.jpg", { people: ["Rose"] });
    const chosen: PlaceSuggestionDTO = {
      id: "montreal",
      label: "Montréal, Québec, Canada",
      city: "Montréal",
      state: "Québec",
      country: "Canada",
      latitude: 45.5,
      longitude: -73.56,
      source: "local",
    };
    const patch = buildPatch({
      ...nothing,
      people: "Marie",
      place: { query: chosen.label, chosen },
    });
    for (const file of ["1978/a.jpg", "1978/b.jpg"]) await archive.write(file, patch ?? {});
    const [a, b] = [await archive.photo("1978/a.jpg"), await archive.photo("1978/b.jpg")];
    expect(a.people).toEqual(["Paul", "Marie"]);
    expect(b.people).toEqual(["Rose", "Marie"]);
    expect([a.city, a.sublocation ?? ""]).toEqual(["Montréal", ""]);
  });
});

describe("the undo button", () => {
  it("names the latest action and undoes that one, albums and details included", async () => {
    archive = await openArchive(["1978/a.jpg", "1978/b.jpg"]);
    const [photo] = await archive.pathsOf(["1978/a.jpg"]);
    await archive.call("createAlbum", { name: "Hiver", filePaths: [photo] });
    await archive.write("1978/a.jpg", { caption: "Au lac" });
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: t.undoStepDetails }));
    const undoAlbum = await screen.findByRole("button", { name: t.undoStepCreateAlbum });
    expect((await archive.photo("1978/a.jpg")).caption ?? "").toBe("");
    expect((await archive.call("getSnapshot", {})).albums).toHaveLength(1);

    fireEvent.click(undoAlbum);
    await waitFor(async () =>
      expect((await archive.call("getSnapshot", {})).albums).toHaveLength(0),
    );
    const none = await screen.findByRole("button", { name: t.undoRenameAction });
    expect((none as HTMLButtonElement).disabled).toBe(true);
  });
});
