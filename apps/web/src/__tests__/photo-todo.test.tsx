import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { versoBridge } from "../bridge/client";
import { FolderOverview } from "../components/FolderOverview";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { AppSnapshot, MediaMetadataDTO } from "../types/domain";
import { dateProblem } from "../utils/photoDates";
import { isTodo, type TodoID } from "../utils/todo";
import { openArchive, type Archive } from "./archive";
import { openTodoRow } from "./openTodoRow";

const t = getCatalog("fr");

let archive: Archive;

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  await archive?.close();
});

function photo(name: string, extra: Partial<MediaMetadataDTO> = {}): MediaMetadataDTO {
  return {
    filePath: `/archive/${name}`,
    filename: name,
    mediaKind: "photo",
    fileSizeBytes: 1000,
    modifiedAtUnixMs: 1,
    isCloudEvicted: false,
    metadataLoaded: true,
    ...extra,
  };
}

describe("dateProblem", () => {
  const now = new Date(2026, 11, 28);
  const lives = { birthYears: { rose: 1983 }, deathYears: { paul: 2001 } };
  const problem = (captureDateRaw: string | null, people: string[] = []) =>
    dateProblem(photo("a.jpg", { captureDateRaw, people }), lives, now)?.kind;

  it("only reports a date that is certainly wrong", () => {
    expect(problem(null)).toBeUndefined();
    expect(problem("1983:01:01 12:00:00", ["Rose"])).toBeUndefined();
    expect(problem("1962", ["Paul"])).toBeUndefined();
    expect(problem("2026:12:29 03:00:00")).toBeUndefined();
    expect(problem("2026:12:30 03:00:00")).toBe("future");
    expect(problem("1719-05-02")).toBe("tooOld");
    expect(problem("0000:00:00 00:00:00")).toBe("unreadable");
    expect(problem("1999:02:31 10:00:00")).toBe("unreadable");
    expect(problem("1982:12:31 10:00:00", ["Paul", "Rose"])).toBe("beforeBirth");
    expect(problem("2001:12:31 10:00:00", ["Paul"])).toBeUndefined();
    expect(problem("2002:01:01 10:00:00", ["Rose", "Paul"])).toBe("afterDeath");
  });

  it("tells what is wrong or missing in a photo", () => {
    const complete = { people: ["Rose"], city: "Percé", caption: "Au bord de l'eau." };
    const all: TodoID[] = [
      "impossibleDate",
      "missingPeople",
      "missingDate",
      "missingPlace",
      "missingStory",
    ];
    const todo = (extra: Partial<MediaMetadataDTO>) =>
      all.filter((id) => isTodo(id, photo("a.jpg", { ...complete, ...extra }), lives));
    expect(todo({ captureDateRaw: "1970:01:01 12:00:00" })).toEqual(["impossibleDate"]);
    expect(todo({ caption: " " })).toEqual(["missingDate", "missingStory"]);
  });
});

it("opens the photos to complete, and says why a date is wrong", async () => {
  archive = await openArchive(["a.jpg", "b.jpg"]);
  await archive.call("setGlobalPause", { paused: true });
  await archive.call("setBirthYear", { name: "Rose", year: 1983 });
  await archive.write("a.jpg", { exifDateString: "1970:01:01 12:00:00", people: ["Rose"] });
  await archive.write("b.jpg", { exifDateString: "1990:01:01 12:00:00", people: ["Rose"] });
  const { rules, birthYears, deathYears } = await archive.call("getSnapshot", {});
  const errors: string[] = [];
  render(
    <FolderOverview
      rule={rules[0]}
      albums={[]}
      lives={{ birthYears, deathYears }}
      selectedSubfolderPath={null}
      viewMode="gallery"
      language="fr"
      t={t}
      onQuickLook={() => {}}
      onOpenStudio={() => {}}
      runCommand={async (command, payload) =>
        (await versoBridge.invoke(command, payload)) as AppSnapshot
      }
      onStatusNotice={() => {}}
      onError={(message) => errors.push(message)}
    />,
  );

  await screen.findByText(fill(t.todoImpossibleDateDetail, { count: 1 }));
  await openTodoRow("impossibleDate");
  const studio = await screen.findByTestId("overview-drilldown-studio");
  const image = (await within(studio).findAllByAltText("a.jpg"))[0];
  expect(within(studio).queryAllByAltText("b.jpg")).toEqual([]);
  fireEvent.click(image.closest("button") ?? image);
  await screen.findByText(fill(t.dateBeforeBirth, { name: "Rose", year: 1983 }));

  const birth = screen.getByLabelText(fill(t.birthYearLabel, { name: "Rose" }));
  fireEvent.change(birth, { target: { value: "1963" } });
  fireEvent.blur(birth);
  await waitFor(async () =>
    expect((await archive.call("getSnapshot", {})).birthYears).toEqual({ rose: 1963 }),
  );
  expect(errors).toEqual([]);
});
