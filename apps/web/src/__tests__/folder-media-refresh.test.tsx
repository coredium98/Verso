import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  clearAllMediaScopeCaches,
  followFiles,
  useFolderMedia,
} from "../hooks/useFolderMediaStore";
import { openArchive, type Archive } from "./archive";

let archive: Archive;

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  await archive.close();
});

function FileNames({ ruleID }: { ruleID: string }) {
  const { items } = useFolderMedia(ruleID, null, (message) => {
    throw new Error(message);
  });
  return <p data-testid="names">{items.map((item) => item.filename).join(" ")}</p>;
}

describe("photo lists follow the disk", () => {
  it.each([
    ["the folder", ""],
    ["a subfolder", "1978/"],
  ])("reads again when files of %s changed", async (_, place) => {
    archive = await openArchive([`${place}a.jpg`]);
    await archive.call("setGlobalPause", { paused: true });
    render(<FileNames ruleID={archive.ruleID} />);
    const shows = (names: string) =>
      waitFor(() => expect(screen.getByTestId("names").textContent).toBe(names));
    await shows("a.jpg");

    await archive.addFile(`${place}b.jpg`);
    await act(async () => void (await archive.lookAgain()));
    await shows("a.jpg b.jpg");

    await archive.removeFile(`${place}a.jpg`);
    await act(async () => void (await archive.lookAgain()));
    await shows("b.jpg");

    // The answer of a command, such as an undo, counts like a push.
    await archive.addFile(`${place}c.jpg`);
    const answer = await archive.call("scanRuleNow", { ruleID: archive.ruleID });
    act(() => followFiles(answer));
    await waitFor(() =>
      expect(screen.getByTestId("names").textContent?.split(" ")).toHaveLength(2),
    );
  });
});
