import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SettingsModal } from "../components/SettingsModal";
import { AnalysisProgress } from "../components/AnalysisProgress";
import { Sidebar } from "../components/Sidebar";
import { VersoStudio } from "../components/VersoStudio";
import { clearAllMediaScopeCaches } from "../hooks/useFolderMediaStore";
import { getCatalog } from "../i18n";
import type { AppSnapshot, PreferencesDTO } from "../types/domain";
import { closeDrafts } from "../utils/draftStorage";
import { openArchive, type Archive } from "./archive";

let archive: Archive;

afterEach(async () => {
  cleanup();
  clearAllMediaScopeCaches();
  await closeDrafts();
  await archive?.close();
});

describe("Archival triage flow, accessibility settings, and live startup indexing progress (zero mocks)", () => {
  it("applies metadata, advances to the next photo with Apply & Next, and reuses previous date and place", async () => {
    archive = await openArchive(["1978/001.jpg", "1978/002.jpg"]);
    await archive.call("setGlobalPause", { paused: true });
    const { rules } = await archive.call("getSnapshot", {});
    const t = getCatalog("fr");
    const errors: string[] = [];
    render(
      <VersoStudio
        rule={rules[0]}
        albums={[]}
        lives={{ birthYears: {}, deathYears: {} }}
        selectedSubfolderPath="1978"
        onSelectSubfolderPath={() => {}}
        viewMode="gallery"
        onChangeViewMode={() => {}}
        language="fr"
        t={t}
        onQuickLook={() => {}}
        runCommand={async () => null}
        onStatusNotice={() => {}}
        onError={(message) => errors.push(message)}
      />,
    );

    fireEvent.click(await screen.findByAltText("001.jpg"));
    const dateInput = await screen.findByPlaceholderText<HTMLInputElement>(
      t.studioDateInputPlaceholder,
    );
    dateInput.focus();
    fireEvent.change(dateInput, { target: { value: "juillet 1978" } });
    screen.getByPlaceholderText(t.studioPlacePlaceholder).focus();
    // The date is saved alone, when its field is left. The place comes later.
    await waitFor(() => expect(dateInput.value).toBe(""));
    fireEvent.change(screen.getByPlaceholderText(t.studioPlacePlaceholder), {
      target: { value: "Mo" },
    });
    // A town that the app knows. What is typed only leaves the computer when the person asks.
    await screen.findByRole("button", { name: /^Montréal/ });
    expect(screen.queryByText(t.studioPlaceSearchOsm)).toBeNull();
    fireEvent.change(screen.getByPlaceholderText(t.studioPlacePlaceholder), {
      target: { value: "Montr" },
    });
    await screen.findByText(t.studioPlaceSearchOsm);
    fireEvent.click(await screen.findByRole("button", { name: /^Montréal/ }));

    // Nothing else to click: the choice is the answer.
    const saved = { captureDateRaw: expect.stringMatching(/^1978:07/), city: "Montréal" };
    await waitFor(async () => {
      expect(errors).toEqual([]);
      expect(await archive.photo("1978/001.jpg")).toMatchObject(saved);
    });

    fireEvent.click(screen.getByTestId("studio-next-btn"));
    // The next photo can take the same date and place.
    const reuseBtn = await screen.findByTestId("studio-reuse-prev-btn");
    await waitFor(() => expect(dateInput.value).toBe(""));
    fireEvent.click(reuseBtn);
    await waitFor(async () => expect(await archive.photo("1978/002.jpg")).toMatchObject(saved));
    expect(errors).toEqual([]);
    expect(archive.asked).not.toContain("searchPlaces");
  });

  it("toggles Large Text + High Contrast in Settings and displays pausable AI progress in Sidebar", () => {
    const t = getCatalog("fr");
    const changes: Partial<PreferencesDTO>[] = [];
    const pauseEvents: boolean[] = [];

    const snapshot: AppSnapshot = {
      version: "1.1.0",
      isGloballyPaused: false,
      launchAtLoginEnabled: false,
      showMenuBarExtra: true,
      uiLanguage: "fr",
      preferences: {
        appearance: "system",
        accentColor: "system",
        textScale: "normal",
        highContrast: false,
        checksForUpdates: true,
      },
      rules: [],
      albums: [],
      birthYears: {},
      deathYears: {},
      recentActivity: [],
      undoableCount: 0,
      steps: { undo: null, redo: null },
    };

    render(
      <div>
        <Sidebar
          width={248}
          snapshot={snapshot}
          t={t}
          selectedRuleID={null}
          selectedAlbumID={null}
          onSelectAlbum={() => {}}
          onAlbumContextMenu={() => {}}
          selectedSubfolderPath={null}
          hasUpdateAvailable={false}
          analysis={
            <AnalysisProgress
              progress={{
                isIndexing: true,
                isPaused: false,
                processedCount: 142,
                totalCount: 502,
                currentFilename: "Vacance-1985-001.tif",
              }}
              t={t}
              onTogglePaused={(paused) => pauseEvents.push(paused)}
            />
          }
          onSelectRule={() => {}}
          onSelectSubfolder={() => {}}
          onRuleContextMenu={() => {}}
          onAddFolder={() => {}}
          onToggleGlobalPause={() => {}}
          onOpenSettings={() => {}}
        />
        <SettingsModal
          t={t}
          language="fr"
          preferences={{
            appearance: "system",
            accentColor: "system",
            textScale: "normal",
            highContrast: false,
            checksForUpdates: true,
          }}
          showMenuBarExtra={true}
          launchAtLogin={false}
          updateState={null}
          checkingUpdate={false}
          onChangeLanguage={() => {}}
          onChangePreferences={(change) => changes.push(change)}
          onToggleShowMenuBarExtra={() => {}}
          onToggleLaunchAtLogin={() => {}}
          onContactsChanged={() => {}}
          onRestoreSuggestions={async () => null}
          onShowIntroduction={() => {}}
          onCheckUpdatesNow={() => {}}
          onClose={() => {}}
        />
      </div>,
    );

    expect(screen.getByTestId("sidebar-ai-progress").textContent).toContain("142 / 502");
    fireEvent.click(screen.getByTestId("sidebar-ai-pause-btn"));
    expect(pauseEvents).toEqual([true]);

    fireEvent.click(screen.getByTestId("text-scale-large"));
    fireEvent.click(screen.getByTestId("high-contrast-switch"));
    const pink = screen.getByRole<HTMLInputElement>("radio", { name: t.accentPink });
    expect(pink.checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: t.accentGreen }));
    expect(changes).toEqual([
      { textScale: "large" },
      { highContrast: true },
      { accentColor: "green" },
    ]);
  });
});
