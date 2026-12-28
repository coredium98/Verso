import { describe, expect, it } from "vitest";
import { enCatalog } from "../i18n/en";
import { frCatalog } from "../i18n/fr";
import { getCatalog } from "../i18n";
import { windowsTexts } from "../i18n/windows";

describe("i18n catalog parity", () => {
  it("keeps identical keys and non-empty strings across French and English catalogs", () => {
    const enKeys = Object.keys(enCatalog).sort();
    const frKeys = Object.keys(frCatalog).sort();

    expect(frKeys).toEqual(enKeys);

    for (const key of enKeys) {
      const enVal = enCatalog[key as keyof typeof enCatalog];
      const frVal = frCatalog[key as keyof typeof frCatalog];
      expect(enVal.trim().length, `EN key ${key} must not be empty`).toBeGreaterThan(0);
      expect(frVal.trim().length, `FR key ${key} must not be empty`).toBeGreaterThan(0);
      expect(enVal).not.toContain("—");
      expect(frVal).not.toContain("—");
    }
  });

  it("never names what only a Mac has on Windows, except in what Windows hides", () => {
    // Contacts and HEIC export are not offered on Windows. The model names say what was used.
    const hidden = /^(createContact|faceModalContactsHint|exportFormatHeic|settingsAIModel)/;
    expect(Object.keys(windowsTexts.fr).sort()).toEqual(Object.keys(windowsTexts.en).sort());
    for (const language of ["fr", "en"] as const) {
      const texts = Object.entries(getCatalog(language, "windows"));
      const macOnly = texts.filter(
        ([key, text]) =>
          !hidden.test(key) &&
          /Finder|FSEvents|Apple Vision|Apple Contacts|Contacts Apple|iCloud|[⌘⇧⌥]|Cmd/.test(text),
      );
      expect(macOnly).toEqual([]);
    }
  });
});
