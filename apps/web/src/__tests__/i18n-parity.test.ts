import { describe, expect, it } from "vitest";
import { enCatalog } from "../i18n/en";
import { frCatalog } from "../i18n/fr";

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

  it("names nothing of the Mac: this interface is the one of Windows", () => {
    for (const catalog of [enCatalog, frCatalog]) {
      const ofMac = Object.entries(catalog).filter(([, text]) =>
        /Finder|macOS|\bMac\b|Apple|iCloud|[⌘⇧⌥]|Cmd/.test(text),
      );
      expect(ofMac).toEqual([]);
    }
  });

  it("speaks to the person in French with « vous »", () => {
    const tooFamiliar = Object.entries(frCatalog).filter(([, text]) =>
      /(?<!\p{L})((tu|ton|ta|tes|toi|te)(?!\p{L})|t')/iu.test(text),
    );
    expect(tooFamiliar).toEqual([]);
  });
});
