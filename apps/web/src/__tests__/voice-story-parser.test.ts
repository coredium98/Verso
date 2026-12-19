import { describe, expect, it } from "vitest";
import { parseSpokenPhotoStory } from "../utils/storyVoiceParser";

describe("100% offline bilingual spoken photo story parser", () => {
  it("extracts French date, museum + city GPS place, people, and full story sentence", () => {
    const result = parseSpokenPhotoStory(
      "c'était en juillet 1978 devant le Musée des beaux-arts à Montréal avec Jeanne et Paul",
      ["Grand-Papa"],
      "fr",
    );

    expect(result.dateText).toBe("juillet 1978");
    expect(result.place?.city).toBe("Montréal");
    expect(result.place?.sublocation).toBe("Musée des beaux-arts");
    expect(result.place?.latitude).toBeCloseTo(45.5017, 2);
    expect(result.people).toEqual(["Jeanne", "Paul"]);
    expect(result.storyText).toBe(
      "C'était en juillet 1978 devant le Musée des beaux-arts à Montréal avec Jeanne et Paul",
    );
  });

  it("extracts season + year and matches already-known family names in English or French", () => {
    const result = parseSpokenPhotoStory("Été 1995 à Québec avec Papa et Marie", ["Papa"], "fr");

    expect(result.dateText).toBe("July 1995");
    expect(result.place?.city).toBe("Québec");
    expect(result.people).toEqual(["Papa", "Marie"]);
  });
});
