import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ExportPhotosDialog } from "../components/ExportPhotosDialog";
import { getCatalog } from "../i18n";

const t = getCatalog("fr");

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

it("the export of the photos starts with the choices of the last time", () => {
  const asked: unknown[] = [];
  const open = () =>
    render(
      <ExportPhotosDialog
        photoCount={2}
        t={t}
        exporting={false}
        onConfirm={(options) => asked.push(options)}
        onClose={() => {}}
      />,
    );
  const confirm = () => fireEvent.click(screen.getByText(`${t.exportConfirmButton} (2)`));
  open();
  fireEvent.change(screen.getByLabelText(t.exportResolutionLabel), { target: { value: "2048" } });
  fireEvent.click(screen.getByRole("checkbox"));
  confirm();
  cleanup();
  open();
  confirm();
  const chosen = { format: "jpeg", maxDimensionPx: 2048, alignFilesystemDates: false };
  expect(asked).toEqual([chosen, chosen]);
});
