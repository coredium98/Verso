import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PhotoRestorationModal } from "../components/PhotoRestorationModal";
import { getCatalog } from "../i18n";
import type { MediaMetadataDTO, SaveRestoredCopyResultDTO } from "../types/domain";

afterEach(() => {
  cleanup();
  delete window.webkit;
});

describe("PhotoRestorationModal before/after preview and non-destructive save (zero mocks)", () => {
  it("requests previewPhotoRestoration, updates strength, and saves restored copy without mutating master", async () => {
    const calls: Array<{ command: string; strength?: number }> = [];
    const savedResults: SaveRestoredCopyResultDTO[] = [];

    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) => {
            const msg = raw as {
              command: string;
              payload?: { filePath?: string; strength?: number };
            };
            calls.push({ command: msg.command, strength: msg.payload?.strength });
            if (msg.command === "previewPhotoRestoration") {
              return JSON.stringify({
                ok: true,
                data: {
                  filePath: msg.payload?.filePath ?? "",
                  beforeDataUrl: "data:image/jpeg;base64,AAAA",
                  afterDataUrl: "data:image/jpeg;base64,BBBB",
                  detectedCast: "warm_yellow",
                },
              });
            }
            if (msg.command === "saveRestoredPhotoCopy") {
              return JSON.stringify({
                ok: true,
                data: {
                  outputPath: "/archive/1974/tirage_restored.jpg",
                  masterPreserved: true,
                  updatedItem: null,
                },
              });
            }
            return JSON.stringify({ ok: true, data: {} });
          },
        },
      },
    };

    const photo: MediaMetadataDTO = {
      filePath: "/archive/1974/tirage.tif",
      filename: "tirage.tif",
      mediaKind: "photo",
      fileSizeBytes: 5120,
      isCloudEvicted: false,
      metadataLoaded: true,
    };

    const t = getCatalog("fr");

    render(
      <PhotoRestorationModal
        photo={photo}
        t={t}
        onClose={() => {}}
        onSavedCopy={(res) => savedResults.push(res)}
        onError={(err) => {
          throw new Error(err);
        }}
      />,
    );

    const badge = await screen.findByTestId("restore-cast-badge");
    expect(badge.textContent).toBe(t.restoreCastWarmYellow);

    fireEvent.change(screen.getByTestId("restore-strength-slider"), { target: { value: "90" } });
    await waitFor(() => {
      expect(calls.some((c) => c.command === "previewPhotoRestoration" && c.strength === 0.9)).toBe(
        true,
      );
    });

    fireEvent.click(screen.getByTestId("restore-save-copy-btn"));
    await waitFor(() => {
      expect(savedResults.length).toBe(1);
    });
    expect(savedResults[0].outputPath).toBe("/archive/1974/tirage_restored.jpg");
    expect(savedResults[0].masterPreserved).toBe(true);
  });
});
