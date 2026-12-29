import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SettingsModal } from "../components/SettingsModal";
import { getCatalog } from "../i18n";

afterEach(() => {
  cleanup();
  delete window.webkit;
});

describe("SettingsModal Master Lock & CSV/JSON Archival Inventory (zero mocks)", () => {
  it("loads master lock state, toggles read-only protection, and exports archival inventory", async () => {
    const calls: Array<{ command: string; payload?: unknown }> = [];
    let locked = false;

    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) => {
            const msg = raw as { command: string; payload?: Record<string, unknown> };
            calls.push({ command: msg.command, payload: msg.payload });
            if (msg.command === "getAIIndexStats") {
              return JSON.stringify({
                ok: true,
                data: {
                  indexedPhotoCount: 12,
                  indexedFaceCount: 5,
                  dismissedSuggestionCount: 0,
                  databaseSizeBytes: 65536,
                  activeFaceModel: "verso-local-vision-128d",
                },
              });
            }
            if (msg.command === "getMasterFilesLocked") {
              return JSON.stringify({ ok: true, data: { masterFilesLocked: locked } });
            }
            if (msg.command === "setMasterFilesLocked") {
              locked = Boolean(msg.payload?.locked);
              return JSON.stringify({ ok: true, data: { masterFilesLocked: locked } });
            }
            if (msg.command === "exportArchivalInventory") {
              return JSON.stringify({
                ok: true,
                data: {
                  csvPath: "/tmp/Verso-Inventory.csv",
                  jsonPath: "/tmp/Verso-Inventory.json",
                  photoCount: 142,
                  cancelled: false,
                },
              });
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

    const lockSwitch = screen.getByTestId("master-lock-switch");
    expect(lockSwitch.getAttribute("aria-checked")).toBe("false");

    await waitFor(() => {
      expect(screen.getByTestId("ai-engine-name").textContent).toContain("Verso Local Vision");
    });

    fireEvent.click(lockSwitch);
    await waitFor(() => {
      expect(screen.getByTestId("master-lock-switch").getAttribute("aria-checked")).toBe("true");
    });
    expect(locked).toBe(true);

    fireEvent.click(screen.getByTestId("export-inventory-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("export-inventory-status").textContent).toContain("142");
    });

    expect(calls.some((c) => c.command === "setMasterFilesLocked")).toBe(true);
    expect(calls.some((c) => c.command === "exportArchivalInventory")).toBe(true);
  });
});
