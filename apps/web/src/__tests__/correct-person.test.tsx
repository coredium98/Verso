import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { VersoStudio } from "../components/VersoStudio";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import { closeDrafts } from "../utils/draftStorage";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");
let archive: Archive;

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  await closeDrafts();
  await archive?.close();
});

const face = {
  id: "rose",
  x: 0.5,
  y: 0.4,
  width: 0.2,
  height: 0.2,
  name: "Rose",
  source: "manual",
};

/** The page of Rose, with the real core behind it. */
async function openRose(files: string[]) {
  archive = await openArchive(files);
  for (const file of files) await archive.write(file, { addedFaceRegions: [face] });
  const { rules } = await archive.call("getSnapshot", {});
  const opened: string[] = [];
  const notices: string[] = [];
  const errors: string[] = [];
  render(
    <VersoStudio
      rule={rules[0]}
      albums={[]}
      lives={{ birthYears: {}, deathYears: {} }}
      selectedSubfolderPath={null}
      onSelectSubfolderPath={() => {}}
      viewMode="gallery"
      onChangeViewMode={() => {}}
      part={{ slice: { kind: "person", name: "Rose" } }}
      onPersonChanged={(wrong, right) => opened.push(`${wrong} → ${right}`)}
      language="fr"
      t={t}
      onQuickLook={() => {}}
      runCommand={async () => null}
      onStatusNotice={(message) => notices.push(message)}
      onError={(message) => errors.push(message)}
    />,
  );
  await screen.findByAltText(files[0]);
  return { opened, notices, errors };
}

const peopleOn = async (file: string) => {
  const { people, faceRegions } = await archive.photo(file);
  return [people, (faceRegions ?? []).map(({ name }) => name)];
};

it("someone named by mistake gets the right name on all the photos", async () => {
  const { opened, notices, errors } = await openRose(["a.jpg", "b.jpg"]);
  fireEvent.click(await screen.findByText(t.changeNameEverywhereAction));
  fireEvent.change(screen.getByLabelText(t.rightNameLabel), { target: { value: "Julie" } });
  fireEvent.click(screen.getByText(t.changeNameAction));
  await waitFor(() => expect(opened).toEqual(["Rose → Julie"]));
  for (const file of ["a.jpg", "b.jpg"]) {
    expect(await peopleOn(file)).toEqual([["Julie"], ["Julie"]]);
  }
  expect(notices.at(-1)).toBe(fill(t.changedNameNotice, { old: "Rose", name: "Julie", count: 2 }));
  expect(errors).toEqual([]);
});

it("only the chosen photo changes, and its face shows beside it", async () => {
  const { opened } = await openRose(["a.jpg", "b.jpg"]);
  const picture = await screen.findByAltText("a.jpg");
  fireEvent.click(picture.closest("button") ?? picture);
  await screen.findByTitle("Rose");
  fireEvent.click(await screen.findByText(fill(t.isNotPersonAction, { name: "Rose" })));
  // Nobody knows who it is.
  fireEvent.click(screen.getByText(t.removeNameAction));
  await waitFor(async () => expect(await peopleOn("a.jpg")).toEqual([[], [""]]));
  expect(await peopleOn("b.jpg")).toEqual([["Rose"], ["Rose"]]);
  expect(opened).toEqual([]);
});
