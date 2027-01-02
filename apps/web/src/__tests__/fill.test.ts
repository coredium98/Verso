import { describe, expect, it } from "vitest";
import { getCatalog, getShownCatalog } from "../i18n";
import { enCatalog } from "../i18n/en";
import { fill } from "../i18n/fill";
import { frCatalog } from "../i18n/fr";

describe("fill", () => {
  it("writes the words that go with the number, as each language does", () => {
    const write = (language: "fr" | "en", count: number) =>
      fill(getCatalog(language).photoCountLabel, { count });
    expect([0, 1, 2].map((count) => write("fr", count))).toEqual([
      "0 photo",
      "1 photo",
      "2 photos",
    ]);
    expect([0, 1, 2].map((count) => write("en", count))).toEqual([
      "0 photos",
      "1 photo",
      "2 photos",
    ]);
  });

  it("can keep the number out of the singular", () => {
    const write = (count: number) =>
      fill(getCatalog("fr").sameEventPlaceChoices, { count }).replace("Lieu à donner ", "");
    expect([write(1), write(3)]).toEqual(["à la photo sans lieu", "aux 3 photos sans lieu"]);
  });

  it("separates the thousands as the language of the page does, but never in a year", () => {
    const write = (language: "fr" | "en") => {
      document.documentElement.lang = language;
      return fill("{count} {count:photo|photos}, {year}", { count: 12345, year: 1985 });
    };
    expect(write("en")).toBe("12,345 photos, 1985");
    expect(write("fr")).toBe(`12\u202f345 photos, 1985`);
  });

  it("keeps a French sign on the line of its word, and leaves English as it is", () => {
    const shown = Object.values(getShownCatalog("fr"));
    expect(shown.filter((text) => / [:?!;»]|« /.test(text))).toEqual([]);
    expect(shown.some((text) => text.includes("\u00a0?"))).toBe(true);
    expect(getShownCatalog("en")).toEqual(getCatalog("en"));
  });

  it("is never replaced by « photo(s) » in the texts", () => {
    for (const catalog of [enCatalog, frCatalog]) {
      const lazy = Object.entries(catalog).filter(([, text]) =>
        /\p{L}\((e|s|es|ies)\)/u.test(text),
      );
      expect(lazy).toEqual([]);
    }
  });
});
