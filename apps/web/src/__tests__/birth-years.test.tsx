import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { versoBridge } from "../bridge/client";
import { FolderOverview } from "../components/FolderOverview";
import { LifeYearsField } from "../components/studio/LifeYearsField";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import type { RunCommand } from "../hooks/usePhotoFiles";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { AppSnapshot, Lives } from "../types/domain";
import { openArchive, type Archive } from "./archive";
import { openTodoRow } from "./openTodoRow";

const t = getCatalog("fr");

let archive: Archive | undefined;

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  await archive?.close();
  archive = undefined;
});

/** A card of an invented person. */
const card = (name: string, birthday: string, more = "") =>
  `BEGIN:VCARD\nVERSION:3.0\nFN:${name}\n${more}BDAY:${birthday}\nEND:VCARD\n`;

const cards = [
  card("Jean Roy", "1930-02-01"),
  card("Jean Roy", "1961-05-20"),
  card("Louise Tremblay", "1932-08-09", "NICKNAME:Maman\n"),
  card("Paul Roy", "1999-11-30"),
].join("");

/** Two real photos of three people. One photo is too old for the contact of Paul. */
async function openFamily() {
  const opened = await openArchive(["1.jpg", "2.jpg"]);
  archive = opened;
  await opened.call("setGlobalPause", { paused: true });
  await opened.write("1.jpg", { people: ["Maman", "Jean Roy"] });
  await opened.write("2.jpg", { people: ["Paul Roy"], exifDateString: "1955:06:01 12:00:00" });
  return opened;
}

/** Contacts from a file of the test: those of the computer are never read. */
async function giveContacts({ writeText, host }: Archive) {
  await host("useContactsFile", await writeText("contacts.vcf", cards));
}

/** The overview of the folder, and what it tells the person. */
async function renderOverview({ call }: Archive) {
  const notices: string[] = [];
  const { rules, birthYears, deathYears } = await call("getSnapshot", {});
  function Overview() {
    const [lives, setLives] = useState<Lives>({ birthYears, deathYears });
    const runCommand: RunCommand = async (command, payload) => {
      const next = (await versoBridge.invoke(command, payload)) as AppSnapshot;
      setLives(next);
      return next;
    };
    return (
      <FolderOverview
        rule={rules[0]}
        albums={[]}
        lives={lives}
        selectedSubfolderPath={null}
        language="fr"
        t={t}
        onQuickLook={() => {}}
        onOpenStudio={() => {}}
        runCommand={runCommand}
        onStatusNotice={(message) => notices.push(message)}
        onError={(message) => notices.push(message)}
      />
    );
  }
  render(<Overview />);
  return notices;
}

const savedYears = async ({ call }: Archive) => (await call("getSnapshot", {})).birthYears;

/** The people that the engine still asks about. */
const waiting = async ({ call, ruleID }: Archive) =>
  (await call("findBirthYears", { ruleID, relativeSubfolderPath: null })).unknown.sort();

describe("birth years from the contacts", () => {
  it("takes the clear years by itself and only asks about the others", async () => {
    const family = await openFamily();
    await giveContacts(family);
    const notices = await renderOverview(family);
    await openTodoRow("births");
    const section = await screen.findByTestId("birth-years-section");
    expect(section.textContent).toContain("Jean Roy (1930 ou 1961), Paul Roy (1999)");
    fireEvent.click(within(section).getByText(t.birthsOpen));

    const row = (name: string) => within(screen.getByRole("region", { name }));
    const isChosen = (name: string) => row(name).getByRole<HTMLInputElement>("checkbox").checked;
    expect(["Jean Roy", "Paul Roy"].map(isChosen)).toEqual([false, false]);
    expect(await savedYears(family)).toEqual({ maman: 1932 });
    expect(row("Paul Roy").getByText(fill(t.birthsOlderPhoto, { year: 1955 }))).toBeTruthy();
    expect(row("Jean Roy").getByText(t.birthsSeveral)).toBeTruthy();

    fireEvent.click(row("Jean Roy").getByRole("button", { name: "1930" }));
    fireEvent.click(screen.getByText(fill(t.birthsConfirm, { count: 1 })));
    await waitFor(() => expect(notices).toEqual([fill(t.birthsDoneNotice, { count: 1 })]));
    expect(await savedYears(family)).toEqual({ "jean roy": 1930, maman: 1932 });
    // Only the strange one still waits.
    await screen.findByText(fill(t.birthsFound, { count: 1 }));
  });

  it("lets the person write a year by hand when no contact gives it", async () => {
    const family = await openFamily();
    const notices = await renderOverview(family);
    await openTodoRow("births");
    await screen.findByText(t.birthsNoContact);
    const label = fill(t.birthYearLabel, { name: "Maman" });
    const year = screen.getByLabelText(label);
    fireEvent.change(year, { target: { value: "1932" } });
    fireEvent.blur(year);
    await waitFor(() => expect(screen.queryByLabelText(label)).toBeNull());
    expect(await savedYears(family)).toEqual({ maman: 1932 });
    expect(notices).toEqual([]);
  });

  it("finds the years once there are contacts", async () => {
    const family = await openFamily();
    await renderOverview(family);
    await openTodoRow("births");
    await screen.findByText(t.birthsNoContact);
    expect(screen.queryByText(t.birthsOpen)).toBeNull();

    cleanup();
    await giveContacts(family);
    await renderOverview(family);
    await openTodoRow("births");
    await screen.findByText(fill(t.birthsFound, { count: 2 }));
    expect(screen.queryByText(t.birthsNoContact)).toBeNull();
  });

  it("forgets only the person whose year is not known", async () => {
    const family = await openFamily();
    await renderOverview(family);
    await openTodoRow("births");
    fireEvent.click(await screen.findByLabelText(`${t.birthsUnknown} : Maman`));
    await screen.findByText(fill(t.todoBirthsDetail, { count: 2 }));

    // The answer is still known the next time.
    await waitFor(async () => expect(await waiting(family)).toEqual(["Jean Roy", "Paul Roy"]));
    cleanup();
    await renderOverview(family);
    await screen.findByText(fill(t.todoBirthsDetail, { count: 2 }));
    expect(await savedYears(family)).toEqual({});
  });

  it("does not propose again what was ignored", async () => {
    const family = await openFamily();
    await giveContacts(family);
    await renderOverview(family);
    await openTodoRow("births");
    const section = await screen.findByTestId("birth-years-section");
    fireEvent.click(within(section).getByText(t.suggestionDismissAction));
    await waitFor(() => expect(screen.queryByTestId("birth-years-section")).toBeNull());
    await waitFor(async () => expect(await waiting(family)).toEqual([]));
    expect(await savedYears(family)).toEqual({ maman: 1932 });
  });

  it("takes the year of the contact that the person chooses, and says when it has none", async () => {
    const family = await openFamily();
    const people = [card("Louise Tremblay", "1932-08-09"), card("Paul Roy Junior", "--11-30")];
    await family.host("useContactsFile", await family.writeText("contacts.vcf", people.join("")));
    await renderOverview(family);
    await openTodoRow("births");

    const choose = async (name: string, contact: string) => {
      fireEvent.click(await screen.findByLabelText(`${t.birthsChooseContact} ${name}`));
      const group = screen.getByRole("group", { name: fill(t.birthsWhoInContacts, { name }) });
      fireEvent.change(within(group).getByRole("textbox"), { target: { value: contact } });
      fireEvent.click(within(group).getByText(t.birthsUseContact));
    };
    await choose("Jean Roy", "Paul Roy Junior");
    const note = fill(t.birthsContactWithoutYear, { contact: "Paul Roy Junior" });
    await screen.findByText(note);
    await choose("Maman", "Louise Tremblay");
    const year = fill(t.birthYearLabel, { name: "Maman" });
    await waitFor(() => expect(screen.queryByLabelText(year)).toBeNull());
    expect(await savedYears(family)).toEqual({ maman: 1932 });
  });
});

describe("the birth year of one person", () => {
  function openField(choices: Array<{ year: number; contact: string }>) {
    const saved: unknown[] = [];
    render(
      <LifeYearsField
        person={{ name: "Maman", birthYear: null, deathYear: null }}
        births={choices}
        t={t}
        onSave={async (...sent) => void saved.push(sent)}
        onError={() => {}}
      />,
    );
    const field = screen.getByLabelText(fill(t.birthYearLabel, { name: "Maman" }));
    return { saved, field: field as HTMLInputElement };
  }

  it("is filled in advance, but only counts once it is confirmed", () => {
    const { saved, field } = openField([{ year: 1932, contact: "Louise Tremblay" }]);
    expect(field.value).toBe("1932");
    fireEvent.blur(field);
    expect(saved).toEqual([]);
    fireEvent.click(screen.getByText(fill(t.birthConfirmOne, { year: 1932 })));
    expect(saved).toEqual([["setBirthYear", "Maman", 1932]]);
  });

  it("is saved once with the Enter key, and another year can be written", () => {
    const { saved, field } = openField([{ year: 1932, contact: "Louise Tremblay" }]);
    field.focus();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(saved).toEqual([["setBirthYear", "Maman", 1932]]);
    fireEvent.change(field, { target: { value: "1933" } });
    fireEvent.blur(field);
    expect(saved[1]).toEqual(["setBirthYear", "Maman", 1933]);
  });

  it("stays empty when two contacts have the same name", () => {
    const { saved, field } = openField([
      { year: 1930, contact: "Jean Roy" },
      { year: 1961, contact: "Jean Roy" },
    ]);
    expect(field.value).toBe("");
    fireEvent.click(screen.getByText(fill(t.birthConfirmOne, { year: 1961 })));
    expect(saved).toEqual([["setBirthYear", "Maman", 1961]]);
  });
});
