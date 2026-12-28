import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { versoBridge } from "../bridge/client";
import {
  clearAllMediaScopeCaches,
  followFiles,
  useFolderMedia,
} from "../hooks/useFolderMediaStore";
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

/** The snapshot of the app once the files of the folder, or of its first subfolder, are others. */
function withFiles(snapshot: AppSnapshot, place: "folder" | "subfolder", filesKey: string) {
  const [rule, ...otherRules] = snapshot.rules;
  const [folder, ...otherFolders] = rule.discoveredSubfolders;
  const changed =
    place === "folder"
      ? { ...rule, filesKey }
      : { ...rule, discoveredSubfolders: [{ ...folder, filesKey }, ...otherFolders] };
  return { ...snapshot, rules: [changed, ...otherRules] };
}

describe("photo lists follow the disk", () => {
  it.each(["folder", "subfolder"] as const)(
    "reads again when files of a %s changed, and only then",
    async (place) => {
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
      const push = (filesKey: string) =>
        act(async () => window.__VERSO_PUSH_SNAPSHOT__?.(withFiles(snapshot, place, filesKey)));

      render(<FileNames ruleID={snapshot.rules[0].id} />);
      await waitFor(() => expect(screen.getByTestId("names").textContent).toBe("a.jpg"));

      // The very first push already brings a new photo.
      filenames.push("b.jpg");
      await push(`${place} 2`);
      await waitFor(() => expect(screen.getByTestId("names").textContent).toBe("a.jpg b.jpg"));

      filenames.shift();
      await push(`${place} 1`);
      await waitFor(() => expect(screen.getByTestId("names").textContent).toBe("b.jpg"));

      const readsBefore = readCount;
      await push(`${place} 1`);
      expect(readCount).toBe(readsBefore);

      // The answer of a command, such as an undo, counts like a push.
      filenames.push("c.jpg");
      act(() => followFiles(withFiles(snapshot, place, `${place} 3`)));
      await waitFor(() => expect(screen.getByTestId("names").textContent).toBe("b.jpg c.jpg"));
    },
  );
});
