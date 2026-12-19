import { describe, expect, it } from "vitest";
import { buildThumbUrl } from "../utils/thumbUrl";

describe("buildThumbUrl", () => {
  it("scales CSS pixel size by devicePixelRatio (clamped to 2x) and encodes mtime and crop", () => {
    const url1x = buildThumbUrl("/Archive/1984/photo 01.tif", 180, {
      mtime: 1700000000123,
      dprOverride: 1,
    });
    expect(url1x).toContain("verso://thumb?");
    expect(url1x).toContain("size=180");
    expect(url1x).toContain("mtime=1700000000123");

    const url2x = buildThumbUrl("/Archive/1984/photo 01.tif", 180, {
      mtime: 1700000000123,
      crop: "0.5000,0.4000,0.2000,0.2000",
      dprOverride: 2,
    });
    expect(url2x).toContain("size=360");
    expect(url2x).toContain("crop=0.5000%2C0.4000%2C0.2000%2C0.2000");

    // 3x DPR is capped at 2x to avoid unnecessary bandwidth/memory spikes
    const url3x = buildThumbUrl("/Archive/1984/photo 01.tif", 200, { dprOverride: 3 });
    expect(url3x).toContain("size=400");
  });
});
