import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { versoBridge } from "../bridge/client";
import { FolderOverview } from "../components/FolderOverview";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { AppSnapshot, MediaMetadataDTO } from "../types/domain";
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

describe("what a photo misses", () => {
  it("tells what is wrong or missing in a photo", () => {
    const complete = { people: ["Rose"], city: "Percé", caption: "Au bord de l'eau." };
    const all: TodoID[] = [
      "impossibleDate",
      "missingPeople",
      "missingDate",
      "missingPlace",
      "missingStory",
    ];
    const todo = (extra: Partial<MediaMetadataDTO>, impossible: string[] = []) =>
      all.filter((id) =>
        isTodo(id, photo("a.jpg", { ...complete, ...extra }), new Set(impossible)),
      );
    const captureDateRaw = "1970:01:01 12:00:00";
    expect(todo({ captureDateRaw }, ["/archive/a.jpg"])).toEqual(["impossibleDate"]);
    expect(todo({ captureDateRaw }, ["/archive/b.jpg"])).toEqual([]);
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
