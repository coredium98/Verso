import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SettingsModal } from "../components/SettingsModal";
import { getCatalog } from "../i18n";
import { formatBytes } from "../utils/format";
import { APP_VERSION } from "../utils/updateChecker";
import { openArchive, type Archive } from "./archive";

let archive: Archive;

afterEach(async () => {
  cleanup();
  await archive.close();
});

const t = getCatalog("fr");

async function openSettings() {
  const { preferences } = await archive.call("getSnapshot", {});
  render(
    <SettingsModal
      t={t}
      language="fr"
      preferences={preferences}
      showMenuBarExtra={true}
      launchAtLogin={false}
      updateState={null}
      checkingUpdate={false}
      onChangeLanguage={() => {}}
      onChangePreferences={() => {}}
      onToggleShowMenuBarExtra={() => {}}
      onToggleLaunchAtLogin={() => {}}
      onContactsChanged={() => {}}
      onRestoreSuggestions={async () => null}
      onShowIntroduction={() => {}}
      onCheckUpdatesNow={() => {}}
      onClose={() => {}}
    />,
  );
}

const shown = (id: string) => screen.getByTestId(id).textContent;
const stats = () => archive.call("getAIIndexStats", {});

describe("the analysis of the photos, in the settings", () => {
  it("counts what the index knows, then forgets all of it", async () => {
    const files = ["a.jpg", "b.jpg", "c.jpg"];
    archive = await openArchive(files);
    const face = { x: 0.3, y: 0.5, width: 0.2, height: 0.2, embedding: [1, 0, 0] };
    await archive.saveAnalysis("a.jpg", {}, [face, { ...face, x: 0.7 }]);
    await archive.saveAnalysis("b.jpg", {});
    const [filePath] = await archive.pathsOf(["c.jpg"]);
    await archive.call("dismissAISuggestions", { keys: [`ocr_date:${filePath}`] });
    const { databaseSizeBytes } = await stats();

    await openSettings();
    await waitFor(() => expect(shown("ai-indexed-photos")).toBe("2"));
    expect(shown("ai-indexed-faces")).toBe("2");
    expect(shown("ai-dismissed-count")).toBe("1");
    expect(databaseSizeBytes).toBeGreaterThan(0);
    expect(shown("ai-db-size")).toBe(formatBytes(databaseSizeBytes, "fr"));
    expect(screen.getByText(`Verso v${APP_VERSION}`)).toBeTruthy();

    // It takes a long time to do again: Verso asks first.
    fireEvent.click(screen.getByTestId("ai-reset-index-btn"));
    fireEvent.click(await screen.findByRole("button", { name: t.cancelAction }));
    expect(await stats()).toMatchObject({ indexedPhotoCount: 2, dismissedSuggestionCount: 1 });
    fireEvent.click(screen.getByTestId("ai-reset-index-btn"));
    fireEvent.click(await screen.findByRole("button", { name: t.resetAnalysisConfirm }));
    await waitFor(() => expect(shown("ai-indexed-photos")).toBe("0"));
    expect(shown("ai-indexed-faces")).toBe("0");
    expect(shown("ai-dismissed-count")).toBe("0");
    expect(await stats()).toMatchObject({
      indexedPhotoCount: 0,
      indexedFaceCount: 0,
      dismissedSuggestionCount: 0,
    });
    // Only the index is forgotten.
    expect(await archive.names()).toEqual(files);
  });

  it("names the face model of this computer, and says what is wrong with it", async () => {
    archive = await openArchive([]);
    const { activeFaceModel, ownFaceModel } = await stats();
    // Which one it is depends on the files of the computer.
    const [name, problem] = {
      "yunet-auraface-2": [
        "AuraFace",
        ownFaceModel === "refused" ? t.settingsAIOwnModelRefused : undefined,
      ],
      "yunet-arcface-r100-int8-2": [t.settingsAIModelOwnArcFace, undefined],
      "no-face-model-1": [t.settingsAIModelNone, t.settingsAIModelNoneHint],
    }[activeFaceModel] ?? [activeFaceModel, undefined];
    await openSettings();
    await waitFor(() => expect(shown("ai-engine-name")).toBe(name));
    expect(screen.queryByTestId("ai-engine-problem")?.textContent).toBe(problem);
  });
});
