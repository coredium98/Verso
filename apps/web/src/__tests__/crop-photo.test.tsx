import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CropPhotoDialog } from "../components/CropPhotoDialog";
import { getCatalog } from "../i18n";
import type { MediaMetadataDTO } from "../types/domain";
import {
  draggedFrame,
  fittedFrame,
  isInsidePhoto,
  largestFrame,
  WHOLE_PHOTO,
  type CropFrame,
} from "../utils/cropFrame";

const level = { photoRatio: 1.5, degrees: 0 };
const proportionsOf = ({ width, height }: CropFrame, photoRatio: number) =>
  (width * photoRatio) / height;

describe("the frame of a crop", () => {
  it("never shows the empty corners of a turned photo", () => {
    for (const degrees of [-45, -12.5, -0.1, 0.1, 3, 45]) {
      for (const photoRatio of [0.6, 1, 1.5, 3]) {
        const view = { photoRatio, degrees };
        expect(isInsidePhoto(WHOLE_PHOTO, view)).toBe(false);
        const frame = fittedFrame(WHOLE_PHOTO, view);
        expect(isInsidePhoto(frame, view)).toBe(true);
        expect(frame.width).toBeGreaterThan(0.2);
        // Only the size changes: the frame keeps its shape and stays in the middle.
        expect(proportionsOf(frame, photoRatio)).toBeCloseTo(photoRatio);
        expect(frame.x + frame.width / 2).toBeCloseTo(0.5);
      }
    }
    expect(fittedFrame(WHOLE_PHOTO, level)).toEqual(WHOLE_PHOTO);
  });

  it("keeps the opposite corner in place, and the chosen proportions", () => {
    const start = largestFrame(1, 1.5);
    expect(proportionsOf(start, 1.5)).toBeCloseTo(1);
    const smaller = draggedFrame(start, { x: 1, y: 1 }, { x: -0.2, y: -0.4 }, 1, level);
    expect(proportionsOf(smaller, 1.5)).toBeCloseTo(1);
    expect([smaller.x, smaller.y]).toEqual([start.x, start.y]);
    const free = draggedFrame(WHOLE_PHOTO, { x: -1, y: 0 }, { x: 0.3, y: 0.3 }, null, level);
    expect(free.x).toBeCloseTo(0.3);
    expect(free).toMatchObject({ y: 0, width: 0.7, height: 1 });
    // A handle dragged past the other side stops before.
    const tiny = draggedFrame(WHOLE_PHOTO, { x: 1, y: 1 }, { x: -2, y: -2 }, null, level);
    expect(tiny).toEqual({ x: 0, y: 0, width: 0.05, height: 0.05 });
  });

  it("slides along the edge of the photo that stops it", () => {
    const start = { x: 0.4, y: 0.4, width: 0.2, height: 0.2 };
    const moved = draggedFrame(start, { x: 0, y: 0 }, { x: 3, y: 0.1 }, null, level);
    expect(moved.x).toBeCloseTo(0.8);
    expect(moved.y).toBeCloseTo(0.5);
  });
});

describe("CropPhotoDialog", () => {
  afterEach(() => {
    cleanup();
    delete window.webkit;
  });

  it("sends the chosen part and the angle, and says where the copy is", async () => {
    const t = getCatalog("fr");
    const sent: Array<{ degrees: number; area: CropFrame }> = [];
    const saved: string[] = [];
    let closed = 0;
    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) => {
            const { command, payload } = raw as {
              command: string;
              payload: { degrees: number; area: CropFrame };
            };
            if (command === "saveCroppedCopy") sent.push(payload);
            return JSON.stringify({ ok: true, data: { outputPath: "/été/a_cropped.jpg" } });
          },
        },
      },
    };
    const photo: MediaMetadataDTO = {
      filePath: "/été/a.jpg",
      filename: "a.jpg",
      mediaKind: "photo",
      pixelWidth: 3000,
      pixelHeight: 2000,
      fileSizeBytes: 1,
      isCloudEvicted: false,
      metadataLoaded: true,
    };
    render(
      <CropPhotoDialog
        photo={photo}
        language="fr"
        t={t}
        onClose={() => (closed += 1)}
        onSavedCopy={(path) => saved.push(path)}
        onError={(message) => {
          throw new Error(message);
        }}
      />,
    );
    const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
    // The whole photo as it is would only be the same photo again.
    expect(button(t.cropSave).disabled).toBe(true);

    fireEvent.click(button("4:3"));
    fireEvent.click(button(t.cropMakePortrait));
    expect(button(t.cropMakeLandscape).disabled).toBe(false);
    fireEvent.keyDown(button(t.cropMoveFrame), { key: "ArrowLeft" });
    fireEvent.change(screen.getByRole("slider"), { target: { value: "2.5" } });
    expect(within(screen.getByTestId("crop-dialog")).getByText("2,5°")).toBeTruthy();

    fireEvent.click(button(t.cropSave));
    await waitFor(() => expect(saved).toEqual(["/été/a_cropped.jpg"]));
    expect(closed).toBe(1);
    const [{ degrees, area }] = sent;
    expect(degrees).toBe(2.5);
    expect(proportionsOf(area, 1.5)).toBeCloseTo(3 / 4);
    expect(isInsidePhoto(area, { photoRatio: 1.5, degrees })).toBe(true);
    expect(area.x + area.width / 2).toBeLessThan(0.5);

    fireEvent.click(button(t.cropReset));
    expect(button(t.cropSave).disabled).toBe(true);
  });
});
