import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SettingsModal } from "../components/SettingsModal";
import { getCatalog } from "../i18n";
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

const lock = () => screen.getByTestId("master-lock-switch");
const isOn = () => lock().getAttribute("aria-checked");

describe("the protection of the original files", () => {
  it("refuses every change of the photos until it is turned off", async () => {
    archive = await openArchive(["1978/a.jpg"]);
    const [filePath] = await archive.pathsOf(["1978/a.jpg"]);
    const before = await archive.photo("1978/a.jpg");
    const rate = () =>
      archive.call("applyMetadataBatch", { filePaths: [filePath], patch: { rating: 4 } });
    const rename = () => archive.call("renamePhoto", { filePath, name: "Rose" });
    await openSettings();
    expect(isOn()).toBe("false");

    fireEvent.click(lock());
    await waitFor(() => expect(isOn()).toBe("true"));
    expect(await rate()).toMatchObject({ updatedCount: 0, failedCount: 1 });
    expect((await rename()).lastError).toBeTruthy();
    expect(await archive.photo("1978/a.jpg")).toEqual(before);

    // The settings can close and open again.
    cleanup();
    await openSettings();
    await waitFor(() => expect(isOn()).toBe("true"));
    fireEvent.click(lock());
    await waitFor(() => expect(isOn()).toBe("false"));
    expect(await rate()).toMatchObject({ updatedCount: 1, failedCount: 0 });
    await rename();
    expect(await archive.names()).toEqual(["1978/Rose.jpg"]);
  });
});
