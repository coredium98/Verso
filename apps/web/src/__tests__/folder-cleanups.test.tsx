import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FolderCleanupDialog } from "../components/FolderCleanupDialog";
import { useAppSnapshot } from "../hooks/useAppSnapshot";
import { useFolderCleanups } from "../hooks/useFolderCleanups";
import { enCatalog as t } from "../i18n/en";
import { openArchive, type Archive } from "./archive";

let archive: Archive;

afterEach(async () => {
  cleanup();
  await archive?.close();
});

/** What the window does after a folder was chosen in the dialog of the system. */
function AddedFolder({ ruleID }: { ruleID: string }) {
  const { snapshot, applySnapshot, notice, setNotice, reportError } = useAppSnapshot();
  const cleanups = useFolderCleanups({
    t,
    snapshot,
    applySnapshot,
    onNotice: setNotice,
    onError: reportError,
  });
  return (
    <>
      <button type="button" onClick={() => void cleanups.offerAll(ruleID)}>
        Added
      </button>
      <p>{notice?.message}</p>
      <FolderCleanupDialog cleanups={cleanups} t={t} />
    </>
  );
}

describe("the cleanups of a folder that was just added", () => {
  it("are offered one after the other, and each one changes nothing before the answer", async () => {
    archive = await openArchive(["chalet/ a.jpg", "chalet/ b.jpg", "chalet/c.jpg"]);
    render(<AddedFolder ruleID={archive.ruleID} />);
    fireEvent.click(screen.getByRole("button", { name: "Added" }));
    await screen.findByRole("heading", { name: t.trimSpacesAutoOfferTitle });
    expect(await archive.names()).toContain("chalet/ a.jpg");
    fireEvent.click(screen.getByRole("button", { name: `${t.trimSpacesConfirmButton} (2)` }));

    await screen.findByRole("heading", { name: t.capitalizeFoldersAutoTitle });
    const cleaned = ["chalet/a.jpg", "chalet/b.jpg", "chalet/c.jpg"];
    expect(await archive.names()).toEqual(cleaned);
    screen.getByText("Cleaned 2 filename(s).");
    fireEvent.click(screen.getByRole("button", { name: t.cancelAction }));

    await screen.findByRole("heading", { name: t.numberExistingAutoTitle });
    expect(await archive.names()).toEqual(cleaned);
    fireEvent.click(screen.getByRole("button", { name: `${t.numberExistingConfirmButton} (3)` }));
    await screen.findByText("Numbered 3 existing file(s).");
    expect(await archive.names()).toEqual([1, 2, 3].map((number) => `chalet/chalet-${number}.jpg`));
    await waitFor(() => expect(screen.queryByRole("heading")).toBeNull());
  });
});
