import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AppNotices } from "../components/AppNotices";
import { frCatalog as t } from "../i18n/fr";
import { readRelease } from "../utils/updateChecker";
import { openArchive, type Archive } from "./archive";
// What GitHub answered on 2027-01-02 about a version that is really published.
import release from "../../../../shared/fixtures/github-release-1.62.0.json";

let archive: Archive;

afterEach(async () => {
  cleanup();
  await archive?.close();
});

const PAGE = "https://github.com/coredium98/Verso/releases";

it("a new version is offered with its installer, and can be skipped", async () => {
  archive = await openArchive([]);
  const update = await readRelease(release, "1.61.1");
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
  screen.getByText(t.updateAvailableBanner.replace("{version}", "1.62.0"));
  const link = screen.getByRole<HTMLAnchorElement>("link", { name: t.updateDownloadAction });
  expect(link.href).toMatch(new RegExp(`^${PAGE}/download/v1\\.62\\.0/Verso-`));
  fireEvent.click(screen.getByRole("button", { name: t.updateSkipAction }));
  expect(done).toEqual(["update"]);
});

it("nothing is offered to someone who has this version", async () => {
  archive = await openArchive([]);
  const update = await readRelease(release, "1.62.0");
  expect(update).toMatchObject({ status: "up_to_date", latestVersion: "1.62.0", releaseUrl: PAGE });
});
