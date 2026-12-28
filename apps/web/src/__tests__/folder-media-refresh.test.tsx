import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { versoBridge } from "../bridge/client";
import { clearAllMediaScopeCaches, useFolderMedia } from "../hooks/useFolderMediaStore";
import type { AppSnapshot } from "../types/domain";

afterEach(() => {
  cleanup();
  clearAllMediaScopeCaches();
  delete window.webkit;
});

function FileNames({ ruleID }: { ruleID: string }) {
  const { items } = useFolderMedia(ruleID, null, (message) => {
    throw new Error(message);
  });
  return <p data-testid="names">{items.map((item) => item.filename).join(" ")}</p>;
}

/** The snapshot of the app once `count` files are in the first subfolder. */
function withFileCount(snapshot: AppSnapshot, count: number): AppSnapshot {
  const [rule, ...otherRules] = snapshot.rules;
  const [folder, ...otherFolders] = rule.discoveredSubfolders;
  const discoveredSubfolders = [{ ...folder, mediaFileCount: count }, ...otherFolders];
  return { ...snapshot, rules: [{ ...rule, discoveredSubfolders }, ...otherRules] };
}

describe("photo lists follow the disk", () => {
  it("reads a folder again when files came or left, and only then", async () => {
    const snapshot = await versoBridge.invoke("getSnapshot", {});
    const filenames = ["a.jpg"];
    let readCount = 0;
    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async () => {
            readCount += 1;
            const data = filenames.map((filename) => ({
              filePath: `/archive/${filename}`,
              filename,
              mediaKind: "photo",
              fileSizeBytes: 1,
              metadataLoaded: true,
            }));
            return JSON.stringify({ ok: true, data });
          },
        },
      },
    };
    const push = (count: number) =>
      act(async () => window.__VERSO_PUSH_SNAPSHOT__?.(withFileCount(snapshot, count)));

    render(<FileNames ruleID={snapshot.rules[0].id} />);
    await waitFor(() => expect(screen.getByTestId("names").textContent).toBe("a.jpg"));

    // The very first push already brings a new photo.
    filenames.push("b.jpg");
    await push(2);
    await waitFor(() => expect(screen.getByTestId("names").textContent).toBe("a.jpg b.jpg"));

    filenames.shift();
    await push(1);
    await waitFor(() => expect(screen.getByTestId("names").textContent).toBe("b.jpg"));

    const readsBefore = readCount;
    await push(1);
    expect(readCount).toBe(readsBefore);
  });
});
