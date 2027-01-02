import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { versoBridge } from "../bridge/client";
import { useAIIndexRevision } from "../hooks/useAIIndexRevision";
import {
  clearAllMediaScopeCaches,
  followFiles,
  publishUpdatedMediaItems,
  useFolderMedia,
} from "../hooks/useFolderMediaStore";
import { openArchive, type Archive } from "./archive";
import { showWindow } from "./showWindow";

let archive: Archive;

afterEach(async () => {
  cleanup();
  showWindow(true);
  clearAllMediaScopeCaches();
  await archive.close();
});

function FileNames({ ruleID }: { ruleID: string }) {
  const { items } = useFolderMedia(ruleID, null, (message) => {
    throw new Error(message);
  });
  return <p data-testid="names">{items.map((item) => item.filename).join(" ")}</p>;
}

it("reads the results of the analysis once, when somebody can see them", async () => {
  archive = await openArchive([]);
  const { result } = renderHook(useAIIndexRevision);
  const tell = (isIndexing: boolean) =>
    act(() =>
      window.__VERSO_AI_PROGRESS__?.({
        isIndexing,
        isPaused: false,
        processedCount: 1,
        totalCount: 2,
      }),
    );
  tell(true);
  tell(true);
  expect(result.current).toBe(0);
  tell(false);
  expect(result.current).toBe(1);

  tell(true);
  showWindow(false);
  tell(false);
  tell(true);
  tell(false);
  expect(result.current).toBe(1);
  showWindow(true);
  expect(result.current).toBe(2);
  showWindow(false);
  showWindow(true);
  expect(result.current).toBe(2);
});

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

  it("keeps an edit when an older reading of the folder ends after it", async () => {
    archive = await openArchive(["a.jpg"]);
    await archive.call("setGlobalPause", { paused: true });
    const { ruleID } = archive;
    const { result } = renderHook(() => useFolderMedia(ruleID, null, () => undefined));
    await waitFor(() => expect(result.current.items[0]?.metadataLoaded).toBe(true));
    const before = result.current.items;

    const filePaths = before.map((item) => item.filePath);
    const edit = await archive.call("applyMetadataBatch", { filePaths, patch: { rating: 3 } });
    act(() => publishUpdatedMediaItems(edit.updatedItems ?? []));
    expect(result.current.items[0].rating).toBe(3);

    act(() => window.__VERSO_PUSH_MEDIA_BATCH__?.({ ruleID, items: before, isComplete: true }));
    expect(result.current.items[0].rating).toBe(3);
  });

  it("keeps the details that arrive before the list of the folder", async () => {
    archive = await openArchive(["a.jpg", "b.jpg"]);
    const { ruleID } = archive;
    const areDetailsHere = new Promise<void>((resolve) => {
      const stop = versoBridge.onMediaBatch(({ isComplete }) => {
        if (!isComplete) return;
        stop();
        resolve();
      });
    });
    archive.delay("listFolderMedia", areDetailsHere);
    const { result } = renderHook(() => useFolderMedia(ruleID, null, () => undefined));
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(result.current.items.map((item) => item.metadataLoaded)).toEqual([true, true]);
    expect(result.current.streamingMetadata).toBe(false);
  });
});
