import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { versoBridge } from "../bridge/client";
import { FolderOverview } from "../components/FolderOverview";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { AppSnapshot } from "../types/domain";
import { openArchive, type Archive } from "./archive";
import { openTodoRow } from "./openTodoRow";

const t = getCatalog("fr");

let archive: Archive;

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  await archive?.close();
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

it("never asks again about a date that the person says is right", async () => {
  archive = await openArchive(["a.jpg"]);
  const { call, ruleID } = archive;
  await call("setGlobalPause", { paused: true });
  await archive.write("a.jpg", { people: ["Rose"], exifDateString: "1970:07:12 12:00:00" });
  await call("setBirthYear", { name: "Rose", year: 1983 });
  const { rules, birthYears, deathYears } = await call("getSnapshot", {});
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
      onError={(message) => {
        throw new Error(message);
      }}
    />,
  );
  await openTodoRow("impossibleDate");
  const studio = await screen.findByTestId("overview-drilldown-studio");
  const image = (await within(studio).findAllByAltText("a.jpg"))[0];
  fireEvent.click(image.closest("button") ?? image);
  fireEvent.click(await screen.findByText(t.dateIsRight));
  await waitFor(() => expect(screen.queryByText(t.dateIsRight)).toBeNull());
  await waitFor(async () => {
    const todo = await call("findFolderTodo", { ruleID, relativeSubfolderPath: null, kept: [] });
    expect(todo.rows.map(({ kind }) => kind)).not.toContain("impossibleDate");
  });
  expect((await archive.photo("a.jpg")).captureDateRaw).toBe("1970:07:12 12:00:00");
});
