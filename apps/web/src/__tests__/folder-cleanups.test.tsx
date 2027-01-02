import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FolderCleanupDialog } from "../components/FolderCleanupDialog";
import { useAppSnapshot } from "../hooks/useAppSnapshot";
import { useFolderCleanups, type CleanupKind } from "../hooks/useFolderCleanups";
import { enCatalog as t } from "../i18n/en";
import { openArchive, type Archive } from "./archive";

let archive: Archive;

afterEach(async () => {
  cleanup();
  await archive?.close();
});

/** What the menu of a folder does. */
function FolderMenu({ ruleID }: { ruleID: string }) {
  const { snapshot, applySnapshot, notice, setNotice, reportError } = useAppSnapshot();
  const cleanups = useFolderCleanups({
    t,
    snapshot,
    applySnapshot,
    onNotice: setNotice,
    onError: reportError,
  });
  const kinds: CleanupKind[] = ["trimSpaces", "capitalizeFolders", "numberExisting"];
  return (
    <>
      {kinds.map((kind) => (
        <button key={kind} type="button" onClick={() => void cleanups.request(kind, ruleID)}>
          {kind}
        </button>
      ))}
      <p>{notice?.message}</p>
      <FolderCleanupDialog cleanups={cleanups} t={t} />
    </>
  );
}

describe("the cleanups of a folder", () => {
  it("come one at a time when they are asked, and change nothing before the answer", async () => {
    archive = await openArchive(["chalet/ a.jpg", "chalet/ b.jpg", "chalet/c.jpg"]);
    render(<FolderMenu ruleID={archive.ruleID} />);
    const choose = (kind: CleanupKind) =>
      fireEvent.click(screen.getByRole("button", { name: kind }));
    choose("trimSpaces");
    await screen.findByRole("heading", { name: t.trimSpacesConfirmTitle });
    expect(await archive.names()).toContain("chalet/ a.jpg");
    fireEvent.click(screen.getByRole("button", { name: `${t.trimSpacesConfirmButton} (2)` }));
    await screen.findByText("Cleaned 2 filenames.");
    const cleaned = ["chalet/a.jpg", "chalet/b.jpg", "chalet/c.jpg"];
    expect(await archive.names()).toEqual(cleaned);
    expect(screen.queryByRole("heading")).toBeNull();

    choose("capitalizeFolders");
    await screen.findByRole("heading", { name: t.capitalizeFoldersTitle });
    fireEvent.click(screen.getByRole("button", { name: t.cancelAction }));
    expect(await archive.names()).toEqual(cleaned);

    choose("numberExisting");
    await screen.findByRole("heading", { name: t.numberExistingTitle });
    fireEvent.click(screen.getByRole("button", { name: `${t.numberExistingConfirmButton} (3)` }));
    await screen.findByText("Numbered 3 existing files.");
    expect(await archive.names()).toEqual([1, 2, 3].map((number) => `chalet/chalet-${number}.jpg`));
    await waitFor(() => expect(screen.queryByRole("heading")).toBeNull());
  });
});
