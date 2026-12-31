import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FolderOverview } from "../components/FolderOverview";
import { LifeYearsField } from "../components/studio/LifeYearsField";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import type { BirthYearsDTO, FolderRuleDTO, MediaMetadataDTO } from "../types/domain";

const t = getCatalog("fr");

const photo: MediaMetadataDTO = {
  filePath: "/archive/1.jpg",
  filename: "1.jpg",
  mediaKind: "photo",
  relativeFolder: "",
  fileSizeBytes: 1,
  modifiedAtUnixMs: 1,
  isCloudEvicted: false,
  metadataLoaded: true,
  people: ["Maman", "Jean Roy", "Paul Roy"],
};

const found: BirthYearsDTO = {
  canAsk: false,
  people: [
    {
      name: "Jean Roy",
      photoYear: null,
      choices: [
        { year: 1930, contact: "Jean Roy" },
        { year: 1961, contact: "Jean Roy" },
      ],
    },
    { name: "Maman", photoYear: null, choices: [{ year: 1932, contact: "Louise Tremblay" }] },
    { name: "Paul Roy", photoYear: 1955, choices: [{ year: 1999, contact: "Paul Roy" }] },
  ],
};

afterEach(() => {
  cleanup();
  clearAllMediaScopeCaches();
  delete window.webkit;
});

/** The overview of a folder. The host gives `first`, then `asked` once macOS has asked. */
function open(first: BirthYearsDTO, asked = first) {
  const sent: Array<[string, unknown]> = [];
  const notices: string[] = [];
  const answers: Record<string, (payload: { ask?: boolean }) => unknown> = {
    listFolderMedia: () => [photo],
    findEvents: () => ({ groups: [], unclearFolders: [] }),
    findPrintedDates: () => [],
    analyzeFolderPeople: () => ({ knownSuggestions: [], unknownClusters: [] }),
    analyzeFolderScans: () => ({ insights: {}, duplicateGroups: [], dismissedKeys: [] }),
    dismissAISuggestions: () => ({ dismissedCount: 1 }),
    findBirthYears: ({ ask }) => (ask ? asked : first),
  };
  window.webkit = {
    messageHandlers: {
      verso: {
        postMessage: async (raw: unknown) => {
          const { command, payload } = raw as { command: string; payload: { ask?: boolean } };
          if (command === "dismissAISuggestions") sent.push([command, payload]);
          return JSON.stringify({ ok: true, data: answers[command]?.(payload) });
        },
      },
    },
  };
  render(
    <FolderOverview
      rule={{ id: "rule", folderName: "Archive" } as FolderRuleDTO}
      albums={[]}
      lives={{ birthYears: {}, deathYears: {} }}
      selectedSubfolderPath={null}
      language="fr"
      t={t}
      onQuickLook={() => {}}
      onOpenStudio={() => {}}
      runCommand={
        (async (command: string, payload: unknown) => {
          sent.push([command, payload]);
          return {};
        }) as never
      }
      onStatusNotice={(message) => notices.push(message)}
      onError={() => {}}
    />,
  );
  return { sent, notices };
}

describe("birth years from the contacts", () => {
  it("confirms the clear ones together and leaves out the others", async () => {
    const { sent, notices } = open(found);
    const section = await screen.findByTestId("birth-years-section");
    expect(section.textContent).toContain("Jean Roy (1930 ou 1961), Maman (1932)");
    fireEvent.click(within(section).getByText(t.birthsOpen));

    const row = (name: string) => within(screen.getByRole("region", { name }));
    const isChosen = (name: string) =>
      (row(name).getByRole("checkbox") as HTMLInputElement).checked;
    expect(["Jean Roy", "Maman", "Paul Roy"].map(isChosen)).toEqual([false, true, false]);
    expect(row("Maman").getByText(/Louise Tremblay/)).toBeTruthy();
    expect(row("Paul Roy").getByText(fill(t.birthsOlderPhoto, { year: 1955 }))).toBeTruthy();
    expect(row("Jean Roy").getByText(t.birthsSeveral)).toBeTruthy();

    fireEvent.click(row("Jean Roy").getByRole("button", { name: "1930" }));
    fireEvent.click(screen.getByText(fill(t.birthsConfirm, { count: 2 })));
    await expect.poll(() => notices).toEqual([fill(t.birthsDoneNotice, { count: 2 })]);
    const people = [
      { name: "Jean Roy", year: 1930 },
      { name: "Maman", year: 1932 },
    ];
    expect(sent).toEqual([["setBirthYears", { people }]]);
  });

  it("asks for the contacts of the Mac only after a click", async () => {
    open({ people: [], canAsk: true }, found);
    fireEvent.click(await screen.findByText(t.birthsAskMacAction));
    expect(await screen.findByText(fill(t.birthsFound, { count: 3 }))).toBeTruthy();
    expect(screen.queryByText(t.birthsAskMac)).toBeNull();
  });

  it("does not propose again what was ignored", async () => {
    const { sent } = open(found);
    const section = await screen.findByTestId("birth-years-section");
    fireEvent.click(within(section).getByText(t.suggestionDismissAction));
    await expect.poll(() => screen.queryByTestId("birth-years-section")).toBeNull();
    const keys = ["birth:jean roy", "birth:maman", "birth:paul roy"];
    expect(sent).toEqual([["dismissAISuggestions", { keys }]]);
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
