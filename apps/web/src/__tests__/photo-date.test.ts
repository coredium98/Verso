import { expect, it } from "vitest";
import { formatExistingExifDate } from "../utils/photoDate";

it("shows only what is known of a date", () => {
  for (const [raw, fr, en] of [
    ["1985:01:01 12:00:00", "1985", "1985"],
    ["1985:07:01 12:00:00", "juillet 1985", "July 1985"],
    ["1985:07:14 12:00:00", "14 juillet 1985", "July 14, 1985"],
    ["1985", "1985", "1985"],
    ["1985-07", "juillet 1985", "July 1985"],
    // A camera wrote this hour, and a person chose this day.
    ["1985:01:01 09:30:00", "1er janvier 1985", "January 1, 1985"],
    ["1985-01-01", "1er janvier 1985", "January 1, 1985"],
    ["1985:02:31 12:00:00", "1985:02:31 12:00:00", "1985:02:31 12:00:00"],
    ["été 1985", "été 1985", "été 1985"],
  ]) {
    expect([formatExistingExifDate(raw, "fr"), formatExistingExifDate(raw, "en")]).toEqual([
      fr,
      en,
    ]);
  }
});
