import { describe, expect, it } from "vitest";
import { buildThumbUrl } from "../utils/thumbUrl";

describe("buildThumbUrl", () => {
  it("encodes spaces as RFC 3986 %20 (never form-urlencoded '+') and preserves literal '+' as %2B", () => {
    const urlWithSpaces = buildThumbUrl(
      "/Users/archive/Mobile Documents/com~apple~CloudDocs/1 - Personnel/Numerisation photo/1980s/1980 - Vacance detox/Vacance - 1985 - 001.tif",
      180,
      {
        mtime: 1700000000123,
        dprOverride: 1,
      },
    );
    expect(urlWithSpaces).toContain("http://verso.localhost/thumb?");
    expect(urlWithSpaces).not.toContain("+");
    expect(urlWithSpaces).toContain("Mobile%20Documents");
    expect(urlWithSpaces).toContain("1980%20-%20Vacance%20detox");
    expect(urlWithSpaces).toContain("Vacance%20-%201985%20-%20001.tif");
    expect(urlWithSpaces).toContain("size=180");
    expect(urlWithSpaces).toContain("mtime=1700000000123");

    const urlWithLiteralPlus = buildThumbUrl("/Archive/C++ Photos/IMG+01.tif", 180, {
      dprOverride: 2,
      crop: "0.5000,0.4000,0.2000,0.2000",
    });
    expect(urlWithLiteralPlus).toContain("C%2B%2B%20Photos");
    expect(urlWithLiteralPlus).toContain("IMG%2B01.tif");
    expect(urlWithLiteralPlus).toContain("size=360");
    expect(urlWithLiteralPlus).toContain("crop=0.5000%2C0.4000%2C0.2000%2C0.2000");

    // 3x DPR is capped at 2x to avoid unnecessary bandwidth/memory spikes
    const url3x = buildThumbUrl("/Archive/1984/photo 01.tif", 200, { dprOverride: 3 });
    expect(url3x).toContain("size=400");
  });
});
