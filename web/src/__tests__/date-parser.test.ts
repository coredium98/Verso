import { describe, expect, it } from "vitest";
import { formatExistingExifDate, parseNaturalDate } from "../utils/dateParser";

describe("parseNaturalDate", () => {
  it("parses French and English written dates, ISO, and DD/MM/YYYY", () => {
    const fr = parseNaturalDate("12 septembre 1978", "fr");
    expect(fr?.precision).toBe("exact");
    expect(fr?.exifDateString).toBe("1978:09:12 12:00:00");
    expect(fr?.iptcDateString).toBe("19780912");

    const frFirst = parseNaturalDate("1er mai 1954", "fr");
    expect(frFirst?.exifDateString).toBe("1954:05:01 12:00:00");

    const iso = parseNaturalDate("1978-09-12", "fr");
    expect(iso?.exifDateString).toBe("1978:09:12 12:00:00");

    const dmy = parseNaturalDate("12/09/1978", "fr");
    expect(dmy?.exifDateString).toBe("1978:09:12 12:00:00");

    const en = parseNaturalDate("September 12, 1978", "en");
    expect(en?.exifDateString).toBe("1978:09:12 12:00:00");
  });

  it("parses month+year, bare year, circa, seasons, and decades", () => {
    const my = parseNaturalDate("juillet 1978", "fr");
    expect(my?.precision).toBe("monthYear");
    expect(my?.exifDateString).toBe("1978:07:01 12:00:00");

    const myNum = parseNaturalDate("07/1978", "fr");
    expect(myNum?.precision).toBe("monthYear");
    expect(myNum?.exifDateString).toBe("1978:07:01 12:00:00");

    const yr = parseNaturalDate("1967", "fr");
    expect(yr?.precision).toBe("year");
    expect(yr?.exifDateString).toBe("1967:01:01 12:00:00");

    const circa = parseNaturalDate("vers 1962", "fr");
    expect(circa?.precision).toBe("circa");
    expect(circa?.circaCaption).toBe("Vers 1962");

    const season = parseNaturalDate("été 1976", "fr");
    expect(season?.precision).toBe("circa");
    expect(season?.exifDateString).toBe("1976:07:01 12:00:00");
    expect(season?.circaCaption).toBe("Été 1976");

    const decade = parseNaturalDate("années 1970", "fr");
    expect(decade?.precision).toBe("circa");
    expect(decade?.exifDateString).toBe("1975:01:01 12:00:00");
  });

  it("formats existing EXIF dates nicely", () => {
    expect(formatExistingExifDate("1954:06:15 12:00:00", "fr")).toBe("15 juin 1954");
    expect(formatExistingExifDate("1954:06:15 12:00:00", "en")).toBe("June 15, 1954");
  });
});
