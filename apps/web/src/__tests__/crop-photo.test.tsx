import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CropPhotoDialog } from "../components/CropPhotoDialog";
import { getCatalog } from "../i18n";
import { openArchive, type Archive } from "./archive";

describe("CropPhotoDialog", () => {
  let archive: Archive;
  afterEach(async () => {
    cleanup();
    await archive.close();
  });

  it("writes a copy of the chosen part, and says where it is", async () => {
    const t = getCatalog("fr");
    archive = await openArchive(["1978/a.jpg"]);
    const [photo] = await archive.call("listFolderMedia", { ruleID: archive.ruleID });
    const saved: string[] = [];
    let closed = 0;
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

    await waitFor(() => expect(button(t.cropSave).disabled).toBe(false));
    fireEvent.click(button(t.cropSave));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(closed).toBe(1);
    // The copy is a real picture with the chosen proportions, and the photo did not change.
    const copy = await archive.call("inspectMedia", { filePath: saved[0] });
    const [width, height] = [copy?.pixelWidth ?? 0, copy?.pixelHeight ?? 0];
    expect(width).toBeGreaterThan(100);
    expect(width / height).toBeCloseTo(3 / 4, 1);
    const original = await archive.call("inspectMedia", { filePath: photo.filePath });
    expect(original).toMatchObject({ pixelWidth: 360, pixelHeight: 360 });

    fireEvent.click(button(t.cropReset));
    await waitFor(() => expect(button(t.cropReset).disabled).toBe(true));
    expect(button(t.cropSave).disabled).toBe(true);
  });
});
