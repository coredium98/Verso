import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PhotoLoupeModal } from "../components/PhotoLoupeModal";
import { VersoStudio } from "../components/VersoStudio";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import type { FolderRuleDTO, MediaMetadataDTO, MediaMetadataPatchDTO } from "../types/domain";

const t = getCatalog("fr");

afterEach(() => {
  cleanup();
  clearAllMediaScopeCaches();
  delete window.webkit;
});

function photo(name: string, extra: Partial<MediaMetadataDTO> = {}): MediaMetadataDTO {
  return {
    filePath: `/archive/1978/${name}`,
    filename: name,
    mediaKind: "photo",
    fileSizeBytes: 1000,
    relativeFolder: "1978",
    modifiedAtUnixMs: 1_700_000_000_000,
    isCloudEvicted: false,
    metadataLoaded: true,
    ...extra,
  };
}

const rule: FolderRuleDTO = {
  id: "rule-1",
  folderPath: "/archive",
  folderName: "archive",
  isEnabled: true,
  targetMode: "subfolders",
  customPrefix: "",
  effectiveDirectPrefix: "archive",
  separator: "-",
  zeroPadDigits: 1,
  counterScope: "perPrefix",
  mediaFilter: "photosAndVideos",
  lowercaseExtension: false,
  includeNestedSubfolders: true,
  autoNormalizeSubfolders: true,
  createdAt: "2026-01-01T00:00:00Z",
  subfolders: [],
  subfolderOverrides: [],
} as unknown as FolderRuleDTO;

type Request = { command: string; payload: Record<string, unknown> };

/** In-memory host that really stores the edits it receives. */
function startHost(photos: MediaMetadataDTO[], lockedPaths: string[] = []) {
  const requests: Request[] = [];
  let stored = photos;
  const answer = ({ command, payload }: Request): unknown => {
    const edit = (change: (item: MediaMetadataDTO) => MediaMetadataDTO) => {
      const paths = payload.filePaths as string[];
      const saved = paths.filter((path) => !lockedPaths.includes(path));
      stored = stored.map((item) => (saved.includes(item.filePath) ? change(item) : item));
      const failedCount = paths.length - saved.length;
      return {
        updatedCount: saved.length,
        failedCount,
        firstError: failedCount > 0 ? "technical detail" : null,
        firstErrorCode: failedCount > 0 ? "fileLocked" : null,
        canUndoMetadata: saved.length > 0,
        updatedItems: stored.filter((item) => saved.includes(item.filePath)),
      };
    };
    switch (command) {
      case "listFolderMedia":
        return stored;
      case "applyMetadataBatch": {
        const patch = payload.patch as MediaMetadataPatchDTO;
        return edit((item) => ({
          ...item,
          caption: patch.caption ?? item.caption,
          captureDateRaw: patch.exifDateString ?? item.captureDateRaw,
        }));
      }
      case "rotateMediaLossless":
        return edit((item) => item);
      case "analyzeFolderScans":
        return { insights: {}, duplicateGroups: [], dismissedKeys: [] };
      case "analyzeFolderPeople":
        throw new Error("the face model is not available");
      case "findVisuallySimilarPhotos":
        return { anchorFilePath: "", matches: [] };
      default:
        return [];
    }
  };
  window.webkit = {
    messageHandlers: {
      verso: {
        async postMessage(message: unknown) {
          const request = message as Request;
          requests.push(request);
          return { ok: true, data: answer(request) };
        },
      },
    },
  };
  return { requests, sent: (command: string) => requests.filter((r) => r.command === command) };
}

function renderStudio(viewMode: "gallery" | "icons" = "gallery") {
  const errors: string[] = [];
  render(
    <VersoStudio
      rule={rule}
      selectedSubfolderPath="1978"
      onSelectSubfolderPath={() => {}}
      viewMode={viewMode}
      onChangeViewMode={() => {}}
      language="fr"
      t={t}
      onQuickLook={() => {}}
      onStatusNotice={() => {}}
      onError={(message) => errors.push(message)}
    />,
  );
  return errors;
}

const valueOf = (field: HTMLElement) => (field as HTMLInputElement).value;

async function selectPhoto(name: string) {
  const image = (await screen.findAllByAltText(name))[0];
  fireEvent.click(image.closest("button") ?? image);
}

describe("Editing photos", () => {
  it("edits the photo reached with the gallery arrows", async () => {
    const host = startHost([photo("a.jpg"), photo("b.jpg")]);
    renderStudio();
    await selectPhoto("a.jpg");
    fireEvent.keyDown(window, { key: "ArrowRight" });

    const date = await screen.findByPlaceholderText(t.studioDateInputPlaceholder);
    fireEvent.change(date, { target: { value: "juillet 1978" } });
    fireEvent.keyDown(date, { key: "Enter", metaKey: true });

    await waitFor(() => expect(host.sent("applyMetadataBatch")).toHaveLength(1));
    expect(host.sent("applyMetadataBatch")[0].payload.filePaths).toEqual(["/archive/1978/b.jpg"]);
  });

  it("rotates only the photo shown in the loupe", async () => {
    const host = startHost([photo("a.jpg"), photo("b.jpg")]);
    renderStudio();
    await selectPhoto("a.jpg");
    fireEvent.keyDown(window, { key: "a", metaKey: true });
    fireEvent.keyDown(window, { code: "Space", key: " " });
    // The loupe is drawn after the studio, which has the same button for the whole selection.
    await screen.findByTestId("loupe-inspector-panel");
    fireEvent.click(screen.getAllByTitle(t.rotateRightTooltip).at(-1) as HTMLElement);

    await waitFor(() => expect(host.sent("rotateMediaLossless")).toHaveLength(1));
    expect(host.sent("rotateMediaLossless")[0].payload.filePaths).toEqual(["/archive/1978/a.jpg"]);
  });

  it("goes through every photo when saving removes them from the active filter", async () => {
    const names = ["a.jpg", "b.jpg", "c.jpg"];
    const host = startHost(names.map((name) => photo(name)));
    renderStudio();
    await selectPhoto("a.jpg");
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(`^${t.studioFilterMissingDate}\\s*\\(?\\d`) }),
    );
    fireEvent.keyDown(window, { code: "Space", key: " " });

    for (let index = 0; index < names.length; index += 1) {
      const date = await screen.findByTestId("loupe-date-input");
      fireEvent.change(date, { target: { value: "juillet 1978" } });
      await waitFor(() =>
        expect((screen.getByTestId("loupe-apply-btn") as HTMLButtonElement).disabled).toBe(false),
      );
      fireEvent.click(screen.getByTestId("loupe-apply-next-btn"));
      await waitFor(() => expect(host.sent("applyMetadataBatch")).toHaveLength(index + 1));
      if (index < names.length - 1) await waitFor(() => expect(valueOf(date)).toBe(""));
    }
    expect(host.sent("applyMetadataBatch").map((r) => r.payload.filePaths)).toEqual(
      names.map((name) => [`/archive/1978/${name}`]),
    );
  });

  it("says why a photo was not changed, in the language of the interface", async () => {
    startHost([photo("a.jpg")], ["/archive/1978/a.jpg"]);
    const errors = renderStudio();
    await selectPhoto("a.jpg");
    const date = await screen.findByPlaceholderText(t.studioDateInputPlaceholder);
    fireEvent.change(date, { target: { value: "1978" } });
    fireEvent.keyDown(date, { key: "Enter", metaKey: true });

    await waitFor(() => expect(errors.at(-1)).toContain(t.photoEditErrorFileLocked));
    expect(errors.at(-1)).not.toContain("technical detail");
  });

  it("asks once for scans and faces, even when the answer is empty or fails", async () => {
    const host = startHost([photo("a.jpg")]);
    renderStudio();
    await selectPhoto("a.jpg");
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(host.sent("analyzeFolderScans")).toHaveLength(1);
    expect(host.sent("analyzeFolderPeople").length).toBeLessThanOrEqual(1);
  });

  it("keeps the text being typed when the same photo is read again", () => {
    const show = (item: MediaMetadataDTO) => (
      <PhotoLoupeModal
        items={[item]}
        activeIndex={0}
        language="fr"
        t={t}
        onChangeIndex={() => {}}
        onRotatePhoto={() => {}}
        onOpenFaceTagModal={() => {}}
        onApplyMetadata={async () => true}
        onNativeQuickLook={() => {}}
        onClose={() => {}}
      />
    );
    const view = render(show(photo("a.jpg")));
    const story = screen.getByTestId("loupe-story-input");
    fireEvent.change(story, { target: { value: "Au chalet" } });
    view.rerender(show(photo("a.jpg", { people: ["Jeanne"], caption: "Autre" })));

    expect(valueOf(story)).toBe("Au chalet");
    expect(valueOf(screen.getByTestId("loupe-people-input"))).toBe("Jeanne");
    view.rerender(show(photo("b.jpg")));
    expect(valueOf(story)).toBe("");
  });
});
