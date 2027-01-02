import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ContactSettings } from "../components/ContactSettings";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import { formatNumber } from "../utils/format";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");

let archive: Archive;

afterEach(async () => {
  cleanup();
  await archive.close();
});

/** The person chooses the file in a window of the system, which then gives it to the engine. */
async function importCards(cards: string[]) {
  const text = cards.map((card) => `BEGIN:VCARD\r\nVERSION:3.0\r\n${card}\r\nEND:VCARD`);
  const file = await archive.writeText("contacts.vcf", text.join("\r\n"));
  await archive.host("useContactsFile", file);
}

describe("ContactSettings", () => {
  it("lists the years that the contacts gave, and tells the rest of the window", async () => {
    archive = await openArchive(["1.jpg"]);
    await archive.write("1.jpg", { people: ["Rose Exemple"] });
    await importCards(["FN:Rose Exemple\r\nBDAY:1931-05-02"]);
    let changes = 0;
    render(<ContactSettings t={t} language="fr" onChanged={() => (changes += 1)} />);
    await screen.findByText(fill(t.contactsYears, { count: 1 }));
    expect(screen.getByRole("listitem", { hidden: true }).textContent).toBe(
      `Rose Exemple · 1931 ${fill(t.birthFromThisContact, { contact: "Rose Exemple" })}`,
    );
    fireEvent.click(screen.getByText(t.contactsForget));
    await waitFor(() => expect(changes).toBe(1));
  });

  it("only offers to import a file when no name was imported", async () => {
    archive = await openArchive([]);
    render(<ContactSettings t={t} language="fr" onChanged={() => {}} />);
    await waitFor(() => expect(archive.asked).toEqual(["getContactList"]));
    expect(screen.getByText(t.contactsImport)).toBeTruthy();
    expect(screen.queryByText(t.contactsForget)).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says how many names and birth years were imported, then forgets them", async () => {
    archive = await openArchive([]);
    const cards = Array.from({ length: 1200 }, (_, index) => `FN:Personne ${index}`);
    await importCards([...cards, "FN:Rose Exemple\r\nBDAY:1931-05-02"]);
    render(<ContactSettings t={t} language="fr" onChanged={() => {}} />);
    const status = await screen.findByRole("status");
    const lines = Array.from(status.children, (line) => line.textContent);
    expect(lines).toEqual([
      fill(t.contactsCount, { count: formatNumber(1201, "fr") }),
      fill(t.contactsBirthYears, { count: 1 }),
    ]);
    expect(await archive.host("searchImportedContacts", "rose")).toEqual(["Rose Exemple"]);

    fireEvent.click(screen.getByText(t.contactsForget));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(await archive.host("searchImportedContacts", "rose")).toEqual([]);
    expect(await archive.call("getContactList", {})).toMatchObject({ count: 0, birthYearCount: 0 });
  });
});
