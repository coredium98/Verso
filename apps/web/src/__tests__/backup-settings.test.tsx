import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BackupSettings } from "../components/BackupSettings";
import { getCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import { openArchive, type Archive } from "./archive";
import { showWindow } from "./showWindow";

const t = getCatalog("fr");

// Real copies of real files take longer on a busy computer.
configure({ asyncUtilTimeout: 20_000 });

let archive: Archive;

afterEach(async () => {
  cleanup();
  showWindow(true);
  await archive.close();
});

const status = () => archive.call("getBackupStatus", {});
const summary = () => screen.getByTestId("backup-summary").textContent;
const button = (name: string) => screen.findByRole("button", { name });

/** The folder around the watched one, in the temporary area of the test, is the other disk. */
async function openWithBackup(files: string[]) {
  archive = await openArchive(files);
  const disk = archive.root.replace(/[\\/][^\\/]+$/, "");
  await archive.host("useBackupFolder", disk);
}

/** Copies what changed, without the interface. */
async function backUp() {
  await archive.call("startBackup", { checkEverything: false });
  await waitFor(async () => expect((await status()).progress ?? null).toBeNull());
}

describe("BackupSettings", { timeout: 60_000 }, () => {
  it("offers nothing to start before a disk is chosen", async () => {
    archive = await openArchive(["a.jpg"]);
    render(<BackupSettings t={t} language="fr" />);
    await waitFor(() => expect(archive.asked).toEqual(["getBackupStatus"]));
    expect(await button(t.backupChoose)).toBeTruthy();
    expect(screen.queryByText(t.backupStart)).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("follows a backup until it ends, then keeps the choices of the person", async () => {
    await openWithBackup(["1978/a.jpg", "1978/b.jpg", "c.jpg"]);
    render(<BackupSettings t={t} language="fr" />);
    const start = await button(t.backupStart);
    expect(screen.getByText((await status()).folder ?? "No folder")).toBeTruthy();
    expect(summary()).toBe(t.backupNever);

    fireEvent.click(start);
    await screen.findByRole("progressbar");
    expect(await button(t.backupStop)).toBeTruthy();
    await waitFor(() => expect(summary()).toMatch(/: 3$/));
    const { completedAt, safeCount, hasCopies } = await status();
    expect({ safeCount, hasCopies }).toEqual({ safeCount: 3, hasCopies: true });
    const format = new Intl.DateTimeFormat("fr", { dateStyle: "long", timeStyle: "short" });
    expect(summary()).toContain(format.format(new Date(completedAt ?? 0)));

    const readings = archive.asked.length;
    await new Promise((resolve) => setTimeout(resolve, 900));
    // Nothing runs anymore: Verso only looks from time to time.
    expect(archive.asked.length).toBeLessThanOrEqual(readings + 1);

    const switches = () =>
      [t.backupAutomatic, t.backupCloud].map((name) =>
        screen.getByRole("switch", { name }).getAttribute("aria-checked"),
      );
    expect(switches()).toEqual(["true", "false"]);
    fireEvent.click(screen.getByRole("switch", { name: t.backupCloud }));
    await waitFor(() => expect(switches()).toEqual(["true", "true"]));
    fireEvent.click(screen.getByRole("switch", { name: t.backupAutomatic }));
    await waitFor(() => expect(switches()).toEqual(["false", "true"]));
    expect(await status()).toMatchObject({ isAutomatic: false, includesCloud: true });
  });

  it("asks nothing while the window is hidden, and looks at once when it is back", async () => {
    archive = await openArchive(["a.jpg"]);
    render(<BackupSettings t={t} language="fr" />);
    await waitFor(() => expect(archive.asked).toHaveLength(1));
    showWindow(false);
    await new Promise((resolve) => setTimeout(resolve, 5_500));
    expect(archive.asked).toHaveLength(1);
    showWindow(true);
    expect(archive.asked).toHaveLength(2);
  });

  it("puts back the photos that the person chooses", async () => {
    const many = Array.from({ length: 201 }, (_, index) => `Notes/${index}.txt`);
    await openWithBackup(["1978/a.jpg", "1978/b.jpg", "1978/c.jpg", ...many]);
    await backUp();
    // Gone before the second backup, which notices it.
    for (const file of [...many, "1978/b.jpg"]) await archive.removeFile(file);
    await backUp();
    // Gone since.
    await archive.removeFile("1978/a.jpg");
    expect(await archive.names()).toEqual(["1978/c.jpg"]);

    render(<BackupSettings t={t} language="fr" />);
    fireEvent.click(await button(t.restoreButton));
    const latest = await screen.findByRole<HTMLInputElement>("checkbox", {
      name: fill(t.restoreSinceLatest, { count: 1 }),
    });
    const earlier = screen.getByRole<HTMLInputElement>("checkbox", {
      name: /sauvegarde du .*: 202/,
    });
    // Only the latest ones are chosen without the person.
    expect([latest.checked, earlier.checked]).toEqual([true, false]);
    expect(screen.getByText(/1978\/a\.jpg/)).toBeTruthy();
    // The list stays short.
    expect(screen.getByText(fill(t.restoreMore, { count: 2 }))).toBeTruthy();

    fireEvent.click(latest);
    const none = screen.getByRole("button", { name: fill(t.restoreHere, { count: 0 }) });
    expect(none).toHaveProperty("disabled", true);
    fireEvent.click(latest);
    fireEvent.click(await button(fill(t.restoreHere, { count: 1 })));
    await screen.findByText("Photos remises à leur place : 1.");
    expect(await archive.names()).toEqual(["1978/a.jpg", "1978/c.jpg"]);

    // The other ones are now the latest.
    fireEvent.click(await button(t.restoreButton));
    fireEvent.click(await button(fill(t.restoreHere, { count: 202 })));
    await screen.findByText("Photos remises à leur place : 202.");
    expect(await archive.names()).toEqual(["1978/a.jpg", "1978/b.jpg", "1978/c.jpg"]);
  });

  it("lets the person decide about a photo that is perhaps still there", async () => {
    await openWithBackup(["1978/a.jpg"]);
    await archive.addFile("1978/portrait.jpg");
    await backUp();
    // Another program moved the photo, then changed it: nothing proves that it is the same one.
    await archive.removeFile("1978/portrait.jpg");
    await archive.addFile("1981/portrait.jpg");
    await archive.write("1981/portrait.jpg", { rating: 4 });

    render(<BackupSettings t={t} language="fr" />);
    fireEvent.click(await button(t.restoreButton));
    const uncertain = await screen.findByRole<HTMLInputElement>("checkbox", {
      name: fill(t.restoreUncertain, { count: 1 }),
    });
    expect(uncertain.checked).toBe(false);
    expect(
      screen.getByText(/1978\/portrait\.jpg — ressemble à « 1981\/portrait\.jpg »/),
    ).toBeTruthy();
    const none = screen.getByRole("button", { name: fill(t.restoreHere, { count: 0 }) });
    expect(none).toHaveProperty("disabled", true);
  });

  it("brings back the albums of the backup", async () => {
    await openWithBackup(["1978/a.jpg"]);
    const filePaths = await archive.pathsOf(["1978/a.jpg"]);
    const { albums } = await archive.call("createAlbum", { name: "Mamie", filePaths });
    await backUp();
    await archive.call("removeAlbum", { albumID: albums[0].id });

    render(<BackupSettings t={t} language="fr" />);
    fireEvent.click(await button(t.restoreButton));
    await screen.findByText(t.restoreNothing);
    fireEvent.click(await button(t.restoreSettings));
    await waitFor(async () => {
      const { albums } = await archive.call("getSnapshot", {});
      expect(albums.map((album) => [album.name, album.photoCount])).toEqual([["Mamie", 1]]);
    });
    expect((await screen.findByRole("status")).textContent).toBe((await status()).restored);
  });
});
