import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AppNotices } from "../components/AppNotices";
import { frCatalog as t } from "../i18n/fr";
import { readRelease } from "../utils/updateChecker";
import { openArchive, type Archive } from "./archive";

let archive: Archive;

afterEach(async () => {
  cleanup();
  await archive?.close();
});

const PAGE = "https://github.com/coredium98/Verso/releases";

/** What GitHub answers, with the installers of both systems: the core takes the one of its own. */
const release = (
  version: string,
  files = ["Verso-macOS-arm64.dmg", "Verso-Windows-x64-setup.exe"],
) => ({
  tag_name: `v${version}`,
  assets: files.map((name) => ({
    name,
    browser_download_url: `${PAGE}/download/v${version}/${name}`,
  })),
});

it("a new version is offered with its installer, and can be skipped", async () => {
  archive = await openArchive([]);
  const update = await readRelease(release("2.1.0"), "2.0.0");
  expect(update.status).toBe("update_available");

  const done: string[] = [];
  render(
    <AppNotices
      t={t}
      error={null}
      notice={null}
      update={update}
      canUndo={false}
      onDismissError={() => done.push("error")}
      onDismissNotice={() => done.push("notice")}
      onDismissUpdate={() => done.push("update")}
      onUndo={() => done.push("undo")}
    />,
  );
  screen.getByText(t.updateAvailableBanner.replace("{version}", "2.1.0"));
  const link = screen.getByRole<HTMLAnchorElement>("link", { name: t.updateDownloadAction });
  expect(link.href).toMatch(new RegExp(`^${PAGE}/download/v2\\.1\\.0/Verso-`));
  fireEvent.click(screen.getByRole("button", { name: t.updateSkipAction }));
  expect(done).toEqual(["update"]);
});

it("nothing is offered for the same version, nor before its installer is there", async () => {
  archive = await openArchive([]);
  for (const found of [release("2.0.0"), release("2.1.0", [])]) {
    const update = await readRelease(found, "2.0.0");
    expect(update).toMatchObject({
      status: "up_to_date",
      latestVersion: "2.0.0",
      releaseUrl: PAGE,
    });
  }
});
