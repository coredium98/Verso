import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ContactSettings } from "../components/ContactSettings";
import { getCatalog } from "../i18n";
import type { ContactListDTO } from "../types/domain";

afterEach(() => {
  cleanup();
  delete window.webkit;
});

describe("ContactSettings", () => {
  it("imports a file, says how many names are new, then forgets them", async () => {
    const t = getCatalog("fr");
    const answers: Record<string, ContactListDTO> = {
      getContactList: { count: 0, birthYearCount: 0, addedCount: null },
      importContacts: { count: 1200, birthYearCount: 41, addedCount: 3 },
      clearContacts: { count: 0, birthYearCount: 0, addedCount: null },
    };
    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) => {
            const { command } = raw as { command: string };
            return JSON.stringify({ ok: true, data: answers[command] });
          },
        },
      },
    };
    render(<ContactSettings t={t} language="fr" />);
    expect(screen.queryByText(t.contactsForget)).toBeNull();
    fireEvent.click(screen.getByText(t.contactsImport));
    expect((await screen.findByRole("status")).textContent).toMatch(/1.200.*: 3.*: 41/);
    fireEvent.click(await screen.findByText(t.contactsForget));
    await screen.findByText(t.contactsImport);
    await expect.poll(() => screen.queryByRole("status")).toBeNull();
  });
});
