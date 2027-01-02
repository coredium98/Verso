import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PeopleClusterBanner } from "../components/PeopleClusterBanner";
import { SubfolderVisualOrganize } from "../components/SubfolderVisualOrganize";
import { clearAllMediaScopeCaches, useFolderMedia } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("fr");

let archive: Archive;

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  await archive.close();
});

function FolderMediaProbe({ ruleID, subfolderPath }: { ruleID: string; subfolderPath: string }) {
  const { items, loading } = useFolderMedia(ruleID, subfolderPath, (message) => {
    throw new Error(message);
  });
  return (
    <div>
      <span data-testid="probe-loading">{loading ? "loading" : "ready"}</span>
      <ul>
        {items.map((item) => (
          <li key={item.filePath}>{item.filename}</li>
        ))}
      </ul>
    </div>
  );
}

describe("going from one subfolder to another", () => {
  it("hides the photos of the last subfolder at once, before the next ones are read", async () => {
    archive = await openArchive(["1980s/Vacances/v.jpg", "1990s/Été/e.jpg"]);
    const { ruleID } = archive;
    const { rerender } = render(
      <FolderMediaProbe ruleID={ruleID} subfolderPath="1980s/Vacances" />,
    );
    await screen.findByText("v.jpg");

    rerender(<FolderMediaProbe ruleID={ruleID} subfolderPath="1990s/Été" />);
    expect(screen.queryByText("v.jpg")).toBeNull();
    expect(screen.getByTestId("probe-loading").textContent).toBe("loading");

    await screen.findByText("e.jpg");
    expect(screen.queryByText("v.jpg")).toBeNull();
    expect(screen.getByTestId("probe-loading").textContent).toBe("ready");
  });

  it("forgets the typed prefix with Escape, and keeps it with Return", async () => {
    archive = await openArchive(["1978/a.jpg"]);
    const { rules } = await archive.call("getSnapshot", {});
    const saved: string[] = [];
    render(
      <SubfolderVisualOrganize
        rule={rules[0]}
        subfolder={rules[0].discoveredSubfolders[0]}
        viewMode="list"
        onChangeViewMode={() => {}}
        language="fr"
        t={t}
        onBackToParent={() => {}}
        onQuickLook={() => {}}
        onSaveOverride={({ customPrefix }) => saved.push(customPrefix)}
        onNumberExisting={() => {}}
        onOpenSeriesOrganizer={() => {}}
        onRevealPath={() => {}}
        onCopyPath={() => {}}
        onError={() => {}}
      />,
    );
    const prefix = screen.getByLabelText<HTMLInputElement>(t.prefixLabel);
    const type = (text: string, key: string) => {
      prefix.focus();
      fireEvent.change(prefix, { target: { value: text } });
      fireEvent.keyDown(prefix, { key });
    };
    type("Chalet", "Escape");
    expect([prefix.value, saved]).toEqual(["1978", []]);
    type("Lac", "Enter");
    expect(saved).toEqual(["Lac"]);
  });

  const files = ["1995/a.jpg", "1995/b.jpg", "1995/c.jpg"];
  const indexedCount = async () => (await archive.call("getAIIndexStats", {})).indexedPhotoCount;

  async function showFaces() {
    const items = await Promise.all(files.map(archive.photo));
    return render(
      <PeopleClusterBanner
        ruleID={archive.ruleID}
        relativeSubfolderPath="1995"
        items={items}
        streamingMetadata={false}
        knownPeopleNames={[]}
        t={t}
        onQuickLook={() => {}}
        onBatchApplied={() => {}}
        onError={(message) => {
          throw new Error(message);
        }}
      />,
    );
  }

  it("only reads what the index knows, until the person asks for a new analysis", async () => {
    archive = await openArchive(files);
    // The same person on two photos. The third one was never analyzed.
    const face = { x: 0.5, y: 0.5, width: 0.3, height: 0.3, embedding: [1, 0, 0] };
    for (const file of files.slice(0, 2)) await archive.saveAnalysis(file, {}, [face]);
    const { container } = await showFaces();
    // An empty banner would make the photos jump.
    expect(container.firstChild).toBeNull();
    const analyze = await screen.findByRole("button", { name: t.peopleClusterRescanButton });
    expect(await indexedCount()).toBe(2);

    fireEvent.click(analyze);
    await waitFor(async () => expect(await indexedCount()).toBe(3), { timeout: 20_000 });
    await waitFor(() => expect(analyze).toHaveProperty("disabled", false));
  }, 30_000);

  it("shows nothing beside the photos of a folder without any known face", async () => {
    archive = await openArchive(files);
    const { container } = await showFaces();
    await waitFor(() => expect(archive.asked).toEqual(["analyzeFolderPeople"]));
    // Enough for the answer to be drawn.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(container.firstChild).toBeNull();
    expect(archive.asked).toEqual(["analyzeFolderPeople"]);
    expect(await indexedCount()).toBe(0);
  });
});
