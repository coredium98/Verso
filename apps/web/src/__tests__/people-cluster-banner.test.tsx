import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PeopleClusterBanner } from "../components/PeopleClusterBanner";
import { getCatalog } from "../i18n";
import { leafFolderLabel, middleTruncateFilename } from "../utils/faceTile";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");

let archive: Archive | undefined;

afterEach(async () => {
  cleanup();
  await archive?.close();
  archive = undefined;
});

/** The face of someone. Two people have nothing in common, and two photos of one person do. */
const faceOf = (person: number, x = 0.5) => ({
  x,
  y: 0.4,
  width: 0.16,
  height: 0.16,
  embedding: Array.from({ length: 512 }, (_, place) => (place === person ? 1 : 0)),
});
const [PAUL, JEANNE, JULIE] = [0, 1, 2];

async function open(files: string[]) {
  const opened = await openArchive(files);
  archive = opened;
  await opened.call("setGlobalPause", { paused: true });
  return opened;
}

/** The banner of the watched folder. What it says to the person goes in the list. */
async function renderBanner({ call, ruleID }: Archive) {
  const notices: string[] = [];
  const banner = async () => (
    <PeopleClusterBanner
      ruleID={ruleID}
      relativeSubfolderPath={null}
      items={await call("listFolderMedia", { ruleID })}
      streamingMetadata={false}
      knownPeopleNames={[]}
      t={t}
      onQuickLook={() => {}}
      onBatchApplied={(_, summary) => notices.push(summary)}
      onError={(message) => {
        throw new Error(message);
      }}
    />
  );
  const { rerender } = render(await banner());
  return { notices, readAgain: async () => rerender(await banner()) };
}

const analysisOf = ({ call, ruleID }: Archive) =>
  call("analyzeFolderPeople", { ruleID, relativeSubfolderPath: null });

/** Who is named on a photo now, on the disk. */
const namesOn = async ({ photo }: Archive, file: string) =>
  ((await photo(file)).faceRegions ?? []).map(({ name }) => name);

function giveName(name: string) {
  const input = screen.getByPlaceholderText(t.peopleClusterNamePlaceholder);
  fireEvent.change(input, { target: { value: name } });
}

describe("PeopleClusterBanner", () => {
  it("names an unknown person on all their photos, and remembers who someone is not", async () => {
    const opened = await open(["1985/001.jpg", "1985/002.jpg", "1985/003.jpg", "1985/paul.jpg"]);
    const { embedding: _, ...place } = faceOf(PAUL);
    const paul = { ...place, id: "paul", name: "Paul", source: "manual" };
    await opened.write("1985/paul.jpg", { addedFaceRegions: [paul] });
    await opened.saveAnalysis("1985/paul.jpg", {}, [faceOf(PAUL)]);
    await opened.saveAnalysis("1985/003.jpg", {}, [faceOf(PAUL, 0.45)]);
    await opened.saveAnalysis("1985/001.jpg", {}, [faceOf(JEANNE, 0.32)]);
    await opened.saveAnalysis("1985/002.jpg", {}, [faceOf(JEANNE, 0.48)]);
    const { notices } = await renderBanner(opened);

    // A face that looks like someone known, and a group of faces that nobody named.
    const whoPill = await screen.findByText(t.peopleClusterWhoIsThis);
    expect(screen.getByText("Paul ?")).toBeTruthy();

    fireEvent.click(whoPill);
    giveName("Jeanne");
    fireEvent.click(screen.getByText("Nommer ces photos (2)"));
    await waitFor(() => expect(notices[0]).toContain("Jeanne"));
    expect(await namesOn(opened, "1985/001.jpg")).toEqual(["Jeanne"]);
    expect(await namesOn(opened, "1985/002.jpg")).toEqual(["Jeanne"]);
    expect(await namesOn(opened, "1985/003.jpg")).toEqual([]);
    await waitFor(() => expect(screen.queryByText(t.peopleClusterWhoIsThis)).toBeNull());

    fireEvent.click(screen.getByText("Paul ?"));
    fireEvent.click(await screen.findByText(t.peopleClusterNotPersonButton));
    await waitFor(() => expect(screen.queryByText("Paul ?")).toBeNull());
    // The face still waits for a name, but never for this one.
    const { groups } = await analysisOf(opened);
    expect(groups.map(({ personName }) => personName)).toEqual([null]);
    expect(groups[0].tiles.flat().map(({ filename }) => filename)).toEqual(["003.jpg"]);
    expect(await namesOn(opened, "1985/003.jpg")).toEqual([]);
  });

  it("keeps the question open, with the typed name, when no photo could be changed", async () => {
    const opened = await open(["a.jpg", "b.jpg"]);
    for (const file of ["a.jpg", "b.jpg"]) await opened.saveAnalysis(file, {}, [faceOf(JEANNE)]);
    await renderBanner(opened);
    fireEvent.click(await screen.findByText(t.peopleClusterWhoIsThis));
    giveName("Jeanne");
    for (const file of ["a.jpg", "b.jpg"]) await opened.protectFile(file);
    const button = screen.getByText<HTMLButtonElement>("Nommer ces photos (2)");
    fireEvent.click(button);
    await waitFor(() => expect(opened.asked).toContain("approveFaceSuggestions"));
    await waitFor(() => expect(button.disabled).toBe(false));
    const input = screen.getByPlaceholderText<HTMLInputElement>(t.peopleClusterNamePlaceholder);
    expect(input.value).toBe("Jeanne");
    expect(await namesOn(opened, "a.jpg")).toEqual([]);
  });

  it("does not ask about someone who was just named beside the photo", async () => {
    const opened = await open(["a.jpg", "b.jpg"]);
    for (const file of ["a.jpg", "b.jpg"]) await opened.saveAnalysis(file, {}, [faceOf(JEANNE)]);
    const { readAgain } = await renderBanner(opened);
    await screen.findByText(t.peopleClusterWhoIsThis);

    // Only the list of people is filled: there is one face, so nothing is left to ask.
    await opened.write("a.jpg", { people: ["Jeanne"] });
    await opened.saveAnalysis("a.jpg", {}, [faceOf(JEANNE)]);
    await readAgain();
    await screen.findByText("Jeanne ?");
    expect(screen.queryByText(t.peopleClusterWhoIsThis)).toBeNull();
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

  it("puts the copies of a photo together, and lets the person see and choose each file", async () => {
    const folder = "2000s/2000 - Mariage";
    const [first, second] = ["040", "047"].map(
      (number) => `${folder}/256368 - Mariage - ${number}.jpg`,
    );
    const copies = ["040", "047"].map(
      (number) => `${folder}/Mariage Julie copy/256368 - Mariage - ${number} copy.jpg`,
    );
    const files = [first, second, ...copies];
    const opened = await open(files);
    // The same hash: these files show the same picture.
    for (const file of files) await opened.saveAnalysis(file, { dhash: 7 }, [faceOf(JULIE, 0.29)]);
    const { notices } = await renderBanner(opened);

    // One picture, not four files.
    const whoPill = await screen.findByText(t.peopleClusterWhoIsThis);
    expect(whoPill.closest("button")?.querySelector(".people-cluster-badge")?.textContent).toBe(
      "1",
    );
    fireEvent.click(whoPill);
    expect(await screen.findByTestId("people-cluster-dup-bar")).toBeTruthy();
    expect(screen.getByText("3 copies en doublon regroupées (4 fichiers au total)")).toBeTruthy();
    const stackBadge = screen.getByTestId("face-tile-stack-badge");
    expect(stackBadge.textContent).toBe("×4");
    // The original stands for its copies.
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(screen.getByLabelText("256368 - Mariage - 040.jpg")).toBeTruthy();

    fireEvent.click(stackBadge);
    expect(screen.getAllByRole("checkbox")).toHaveLength(4);
    expect(screen.getAllByText("Mariage Julie copy")).toHaveLength(2);
    expect(screen.getAllByText("2000 - Mariage")).toHaveLength(2);
    expect(screen.getAllByText("Doublon")).toHaveLength(4);

    fireEvent.click(screen.getByLabelText("256368 - Mariage - 040 copy.jpg"));
    fireEvent.click(screen.getByLabelText("256368 - Mariage - 047 copy.jpg"));
    giveName("Julie");
    fireEvent.click(screen.getByText("Nommer ces photos (2)"));
    await waitFor(() => expect(notices).toHaveLength(1));
    for (const file of [first, second]) expect(await namesOn(opened, file)).toEqual(["Julie"]);
    for (const file of copies) expect(await namesOn(opened, file)).toEqual([]);
  });
});
