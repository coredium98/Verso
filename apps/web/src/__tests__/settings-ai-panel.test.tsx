import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SettingsModal } from "../components/SettingsModal";
import { getCatalog } from "../i18n";
import type { VersoIndexStatsDTO } from "../types/domain";
import { APP_VERSION } from "../utils/updateChecker";

afterEach(() => {
  cleanup();
  delete window.webkit;
});

describe("SettingsModal on-device AI engine panel (zero mocks)", () => {
  it("loads local SQLite AI index stats and resets indexed faces and dismissals", async () => {
    const invokedCommands: string[] = [];
    let currentStats: VersoIndexStatsDTO = {
      indexedPhotoCount: 418,
      indexedFaceCount: 912,
      dismissedSuggestionCount: 14,
      databaseSizeBytes: 3_670_016,
      activeFaceModel: "arcface-r100-ane",
    };

    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) => {
            const msg = raw as { command: string };
            invokedCommands.push(msg.command);
            if (msg.command === "getAIIndexStats") {
              return JSON.stringify({ ok: true, data: currentStats });
            }
            if (msg.command === "clearAIIndex") {
              currentStats = {
                indexedPhotoCount: 0,
                indexedFaceCount: 0,
                dismissedSuggestionCount: 0,
                databaseSizeBytes: 0,
                activeFaceModel: "arcface-r100-ane",
              };
              return JSON.stringify({ ok: true, data: currentStats });
            }
            if (msg.command === "getBackupStatus") {
              return JSON.stringify({ ok: false, error: "No backup in this test" });
            }
            return JSON.stringify({ ok: true, data: {} });
          },
        },
      },
    };

    const t = getCatalog("fr");

    render(
      <SettingsModal
        t={t}
        language="fr"
        preferences={{
          appearance: "system",
          textScale: "normal",
          highContrast: false,
          checksForUpdates: true,
        }}
        showMenuBarExtra={true}
        launchAtLogin={false}
        updateState={null}
        checkingUpdate={false}
        onChangeLanguage={() => {}}
        onChangePreferences={() => {}}
        onToggleShowMenuBarExtra={() => {}}
        onToggleLaunchAtLogin={() => {}}
        onCheckUpdatesNow={() => {}}
        onClose={() => {}}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("ai-indexed-photos").textContent).toBe("418");
    });

    expect(screen.getByTestId("ai-engine-name").textContent).toContain(
      "ArcFace-R100 Neural Engine",
    );
    expect(screen.getByTestId("ai-indexed-faces").textContent).toBe("912");
    expect(screen.getByTestId("ai-dismissed-count").textContent).toBe("14");
    expect(screen.getByTestId("ai-db-size").textContent).toBe("3,5 Mo");
    expect(screen.getByText(`Verso v${APP_VERSION}`)).toBeTruthy();

    fireEvent.click(screen.getByTestId("ai-reset-index-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("ai-indexed-photos").textContent).toBe("0");
    });

    expect(screen.getByTestId("ai-indexed-faces").textContent).toBe("0");
    expect(screen.getByTestId("ai-dismissed-count").textContent).toBe("0");
    expect(screen.getByTestId("ai-db-size").textContent).toBe("0 Ko");
    expect(invokedCommands).toContain("getAIIndexStats");
    expect(invokedCommands).toContain("getMasterFilesLocked");
    expect(invokedCommands).toContain("clearAIIndex");
  });

  it("names the face model of Windows and says what is wrong with it", async () => {
    let stats: VersoIndexStatsDTO = {
      indexedPhotoCount: 0,
      indexedFaceCount: 0,
      dismissedSuggestionCount: 0,
      databaseSizeBytes: 0,
      activeFaceModel: "yunet-auraface-2",
      ownFaceModel: "absent",
    };
    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) =>
            (raw as { command: string }).command === "getAIIndexStats"
              ? { ok: true, data: stats }
              : { ok: false, error: "Not in this test" },
        },
      },
    };
    const t = getCatalog("en");
    const show = async (change: Partial<VersoIndexStatsDTO>, name: string) => {
      cleanup();
      stats = { ...stats, ...change };
      render(
        <SettingsModal
          t={t}
          language="en"
          preferences={{
            appearance: "system",
            textScale: "normal",
            highContrast: false,
            checksForUpdates: true,
          }}
          showMenuBarExtra={true}
          launchAtLogin={false}
          updateState={null}
          checkingUpdate={false}
          onChangeLanguage={() => {}}
          onChangePreferences={() => {}}
          onToggleShowMenuBarExtra={() => {}}
          onToggleLaunchAtLogin={() => {}}
          onCheckUpdatesNow={() => {}}
          onClose={() => {}}
        />,
      );
      await waitFor(() => expect(screen.getByTestId("ai-engine-name").textContent).toBe(name));
      return screen.queryByTestId("ai-engine-problem")?.textContent;
    };

    expect(await show({}, "AuraFace")).toBeUndefined();
    expect(await show({ ownFaceModel: "refused" }, "AuraFace")).toBe(t.settingsAIOwnModelRefused);
    const own = { activeFaceModel: "yunet-arcface-r100-int8-2", ownFaceModel: "used" } as const;
    expect(await show(own, t.settingsAIModelOwnArcFace)).toBeUndefined();
    const none = { activeFaceModel: "no-face-model-1", ownFaceModel: "absent" } as const;
    expect(await show(none, t.settingsAIModelNone)).toBe(t.settingsAIModelNoneHint);
  });

  it("says why the original files could not be protected", async () => {
    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) => {
            const { command } = raw as { command: string };
            return command === "setMasterFilesLocked"
              ? { ok: false, error: "disk is read-only" }
              : { ok: false, error: "Not in this test" };
          },
        },
      },
    };
    render(
      <SettingsModal
        t={getCatalog("en")}
        language="en"
        preferences={{
          appearance: "system",
          textScale: "normal",
          highContrast: false,
          checksForUpdates: true,
        }}
        showMenuBarExtra={true}
        launchAtLogin={false}
        updateState={null}
        checkingUpdate={false}
        onChangeLanguage={() => {}}
        onChangePreferences={() => {}}
        onToggleShowMenuBarExtra={() => {}}
        onToggleLaunchAtLogin={() => {}}
        onCheckUpdatesNow={() => {}}
        onClose={() => {}}
      />,
    );

    fireEvent.click(screen.getByTestId("master-lock-switch"));
    expect((await screen.findByRole("alert")).textContent).toContain("disk is read-only");
  });
});
