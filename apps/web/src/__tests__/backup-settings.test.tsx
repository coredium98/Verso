import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BackupSettings } from "../components/BackupSettings";
import { getCatalog } from "../i18n";
import type { BackupOptionsDTO, BackupStatusDTO, LostPhotosDTO } from "../types/domain";

afterEach(() => {
  cleanup();
  delete window.webkit;
});

type Payload = Partial<BackupOptionsDTO> & { checkEverything?: boolean };

describe("BackupSettings", () => {
  it("chooses a disk, follows the backup until it ends, then shows what was not copied", async () => {
    const t = getCatalog("fr");
    const commands: string[] = [];
    let readings = 0;
    let status: BackupStatusDTO = {
      folder: null,
      isConnected: false,
      isAutomatic: true,
      includesCloud: false,
      progress: null,
      completedAt: null,
      safeCount: 0,
      notices: [],
      hasCopies: false,
      restored: null,
    };
    const answer = (command: string, payload?: Payload) => {
      commands.push(command);
      if (command === "setBackupOptions") status = { ...status, ...payload };
      if (command === "chooseBackupFolder") {
        status = { ...status, folder: "/Volumes/Famille", isConnected: true };
      } else if (command === "startBackup") {
        const progress = {
          isStopping: false,
          doneCount: 1,
          totalCount: 4,
          currentFilename: "a.jpg",
        };
        const isChecking = Boolean(payload?.checkEverything);
        status = {
          ...status,
          progress: { ...progress, isChecking, isRestoring: false, doneBytes: 25, totalBytes: 100 },
        };
      } else if (status.progress && ++readings > 1) {
        status = {
          ...status,
          progress: null,
          completedAt: "2026-12-28T15:00:00.000Z",
          safeCount: 1234,
          notices: [{ text: "Non copiés : 1", files: ["b.jpg — seulement dans le nuage"] }],
        };
      }
      return status;
    };
    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) => {
            const { command, payload } = raw as {
              command: string;
              payload?: Payload;
            };
            return JSON.stringify({ ok: true, data: answer(command, payload) });
          },
        },
      },
    };

    render(<BackupSettings t={t} language="fr" />);
    expect(screen.queryByText(t.backupStart)).toBeNull();
    fireEvent.click(screen.getByText(t.backupChoose));
    await screen.findByText("/Volumes/Famille");
    expect(screen.getByTestId("backup-summary").textContent).toBe(t.backupNever);

    fireEvent.click(screen.getByText(t.backupStart));
    await screen.findByText("Copie : 1 sur 4");
    expect(screen.getByRole("progressbar").getAttribute("value")).toBe("0.25");
    await waitFor(
      () => expect(screen.getByTestId("backup-summary").textContent).toContain("28 décembre 2026"),
      { timeout: 3000 },
    );
    expect(screen.getByTestId("backup-summary").textContent).toMatch(/1.234/);
    expect(screen.getByText("b.jpg — seulement dans le nuage")).toBeTruthy();

    const readingsAtTheEnd = commands.length;
    await new Promise((resolve) => setTimeout(resolve, 900));
    // Nothing runs anymore: Verso only looks from time to time.
    expect(commands.length).toBeLessThanOrEqual(readingsAtTheEnd + 1);

    const switches = () =>
      [t.backupAutomatic, t.backupCloud].map((name) =>
        screen.getByRole("switch", { name }).getAttribute("aria-checked"),
      );
    expect(switches()).toEqual(["true", "false"]);
    fireEvent.click(screen.getByRole("switch", { name: t.backupCloud }));
    await waitFor(() => expect(switches()).toEqual(["true", "true"]));
    fireEvent.click(screen.getByRole("switch", { name: t.backupAutomatic }));
    await waitFor(() => expect(switches()).toEqual(["false", "true"]));
  });

  it("puts back the photos that the person chooses, and copies everything on request", async () => {
    const t = getCatalog("fr");
    const sent: [string, unknown][] = [];
    const status: BackupStatusDTO = {
      folder: "/Volumes/Famille",
      isConnected: true,
      isAutomatic: true,
      includesCloud: false,
      progress: null,
      completedAt: "2026-12-28T15:00:00.000Z",
      safeCount: 9,
      notices: [],
      hasCopies: true,
      restored: null,
    };
    const lost: LostPhotosDTO = {
      moments: [
        { id: "latest", date: null, isUncertain: false, count: 1, files: ["Photos/a.jpg"] },
        {
          id: "2026-12-20 14-03-22",
          date: "2026-12-20T14:03:22",
          isUncertain: false,
          count: 300,
          files: ["Photos/b.jpg"],
        },
        {
          id: "uncertain",
          date: null,
          isUncertain: true,
          count: 2,
          files: ["Photos/c.jpg — ressemble à « Photos/d.jpg »"],
        },
      ],
      earlierFolder: "/Volumes/Famille/Verso Backup/Anciennes versions",
    };
    window.webkit = {
      messageHandlers: {
        verso: {
          postMessage: async (raw: unknown) => {
            const { command, payload } = raw as { command: string; payload?: unknown };
            if (command !== "getBackupStatus") sent.push([command, payload]);
            const restored = "Photos remises à leur place : 301.";
            const answers: Record<string, unknown> = {
              findLostPhotos: lost,
              restorePhotos: { ...status, restored },
            };
            return JSON.stringify({ ok: true, data: answers[command] ?? status });
          },
        },
      },
    };

    render(<BackupSettings t={t} language="fr" />);
    fireEvent.click(await screen.findByText(t.restoreButton));
    fireEvent.click(await screen.findByRole("checkbox", { name: /20 décembre 2026.*: 300/ }));
    expect(screen.getByText("Et 299 de plus")).toBeTruthy();
    const uncertain = { name: "Peut-être déjà là, modifiées : 2" };
    expect(screen.getByRole<HTMLInputElement>("checkbox", uncertain).checked).toBe(false);
    fireEvent.click(screen.getByText("Remettre 301"));
    await screen.findByText("Photos remises à leur place : 301.");
    expect(sent.at(-1)).toEqual(["restorePhotos", { moments: ["latest", "2026-12-20 14-03-22"] }]);

    fireEvent.click(screen.getByText(t.restoreButton));
    const name = "Absentes depuis la dernière sauvegarde : 1";
    fireEvent.click(await screen.findByRole("checkbox", { name }));
    expect(screen.getByText<HTMLButtonElement>("Remettre 0").disabled).toBe(true);
    fireEvent.click(screen.getByText(t.restoreEarlier));
    fireEvent.click(screen.getByText(t.restoreEverything));
    await waitFor(() => expect(sent.at(-1)?.[0]).toBe("restoreEverything"));
    expect(sent.at(-2)).toEqual(["revealInFinder", { path: lost.earlierFolder }]);

    fireEvent.click(screen.getByText(t.restoreButton));
    fireEvent.click(await screen.findByText(t.restoreSettings));
    await waitFor(() => expect(sent.at(-1)?.[0]).toBe("restoreSettings"));
  });
});
