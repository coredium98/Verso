import { renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { RenameRecordDTO } from "../types/domain";
import {
  followRenames,
  followUndo,
  forgetAllDrafts,
  typeFields,
  useTypedFields,
} from "../utils/draftStorage";

afterEach(forgetAllDrafts);

const LATER = "2999-01-01T00:00:00.000Z";

function renamed(from: string, to: string, extra: Partial<RenameRecordDTO> = {}): RenameRecordDTO {
  return {
    id: `${from} ${to}`,
    ruleID: "rule",
    directoryPath: "/archive",
    originalFilename: from,
    newFilename: to,
    appliedPrefix: "",
    sequenceNumber: 0,
    timestamp: LATER,
    destinationPath: `/archive/${to}`,
    batchID: "one action",
    ...extra,
  };
}

const dateOf = (path: string) => renderHook(() => useTypedFields([path])).result.current.date;

it("follows photos that exchange their names, once", () => {
  typeFields(["/archive/a.jpg"], { date: "1978" });
  typeFields(["/archive/b.jpg"], { date: "1990" });
  const action = [renamed("a.jpg", "b.jpg"), renamed("b.jpg", "a.jpg")];
  followRenames(action);
  // The same list comes back with every state of the app.
  followRenames(action);
  expect([dateOf("/archive/b.jpg"), dateOf("/archive/a.jpg")]).toEqual(["1978", "1990"]);

  followUndo(action, []);
  expect([dateOf("/archive/a.jpg"), dateOf("/archive/b.jpg")]).toEqual(["1978", "1990"]);
});

it("follows a photo to another folder, also on Windows", () => {
  typeFields(["C:\\Photos\\a.jpg"], { date: "1978" });
  const move = { directoryPath: "C:\\Photos\\Lac", originalDirectory: "C:\\Photos" };
  const destinationPath = "C:\\Photos\\Lac\\a.jpg";
  followRenames([renamed("a.jpg", "a.jpg", { ...move, kind: "move", destinationPath })]);
  expect(dateOf(destinationPath)).toBe("1978");
});

it("leaves the text of a new photo that has the name of one renamed before", () => {
  typeFields(["/archive/a.jpg"], { date: "1978" });
  followRenames([renamed("a.jpg", "b.jpg", { timestamp: "2020-01-01T00:00:00.000Z" })]);
  expect(dateOf("/archive/a.jpg")).toBe("1978");
});
