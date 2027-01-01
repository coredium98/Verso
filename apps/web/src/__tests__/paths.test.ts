import { expect, it } from "vitest";
import { joinDisplayPath, splitPathSegments } from "../utils/paths";

it("splits and joins the paths of Windows and of a network folder", () => {
  expect(splitPathSegments("C:\\Users\\alice\\Pictures\\1984")).toEqual([
    "C:",
    "Users",
    "alice",
    "Pictures",
    "1984",
  ]);
  expect(splitPathSegments("/Volumes/Archive/1984")).toEqual(["Volumes", "Archive", "1984"]);
  expect(joinDisplayPath("C:\\Users\\alice\\Photos\\", "1980s/1980 - Vacances")).toBe(
    "C:\\Users\\alice\\Photos\\1980s\\1980 - Vacances",
  );
  expect(joinDisplayPath("/Volumes/Archive/Photos/", "1980s/1980 - Vacances")).toBe(
    "/Volumes/Archive/Photos/1980s/1980 - Vacances",
  );
});
