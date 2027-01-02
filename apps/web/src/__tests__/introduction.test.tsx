import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { IntroductionDialog } from "../components/IntroductionDialog";
import { SfIcon, type SfIconName } from "../components/SfIcons";
import { getCatalog } from "../i18n";
import type { AccentColor } from "../types/domain";
import { openArchive, type Archive } from "./archive";

const t = getCatalog("en");
let archive: Archive;

async function open(language: "en" | "fr" = "en") {
  archive = await openArchive(["1978/a.jpg"]);
  await archive.call("setLanguage", { language });
  await archive.call("setPreferences", { checksForUpdates: false });
}

async function read(page: "welcome" | "news") {
  const found = await archive.call("getIntroduction", { page });
  if (!found) throw new Error(`No page of ${page}`);
  return found;
}

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

afterEach(async () => {
  cleanup();
  await archive.close();
});

describe("the welcome and the news", () => {
  it.each(["en", "fr"] as const)(
    "name the tabs and the icons as the app does (%s)",
    async (language) => {
      await open(language);
      const names = getCatalog(language);
      const [welcome, news] = await Promise.all([read("welcome"), read("news")]);
      expect(welcome.pages[0].title).toBe(names.introductionWelcome);
      expect(welcome.pages[1].items.map((item) => item.title)).toEqual([
        names.tabOverview,
        names.tabVersoStudio,
        names.tabOrganization,
      ]);
      expect(news.pages[0].title).toBe(names.introductionNews);
      for (const { symbol } of [...welcome.pages, ...news.pages].flatMap((page) => page.items)) {
        const { container } = render(<SfIcon name={symbol as SfIconName} />);
        expect(container.querySelector("svg")?.childElementCount, symbol).toBeGreaterThan(0);
      }
    },
  );

  it("leads someone new to a first folder, and can be left on the way", async () => {
    await open();
    const done: string[] = [];
    const introduction = await read("welcome");
    render(
      <IntroductionDialog
        introduction={introduction}
        needsFolder
        accentColor="system"
        t={t}
        onChooseFolder={() => done.push("folder")}
        onClose={() => done.push("close")}
      />,
    );
    click(t.introductionLater);
    expect(done).toEqual(["close"]);
    click(t.introductionContinue);
    screen.getByRole("heading", { name: introduction.pages[1].title });
    screen.getByRole("img", { name: "Page 2 of 3" });
    click(t.introductionBack);
    click(t.introductionContinue);
    click(t.introductionContinue);
    click(t.introductionChooseFolder);
    expect(done).toEqual(["close", "close", "folder"]);
  });

  it("only come back when the person asks, in the settings", async () => {
    await open();
    render(<App />);
    await screen.findByRole("heading", { level: 1, name: "Archive" });
    await waitFor(() => expect(archive.asked).toContain("getIntroduction"));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.keyDown(window, { key: ",", ctrlKey: true });
    fireEvent.click(await screen.findByRole("button", { name: t.introductionNews }));
    await screen.findByRole("dialog", { name: t.introductionNews });
    click(t.introductionDone);
    await waitFor(() => expect(archive.asked).toContain("introductionSeen"));
    expect(screen.queryByRole("dialog", { name: t.introductionNews })).toBeNull();
  });

  it("shows the logo in the color that the person chose", async () => {
    await open();
    const introduction = await read("news");
    const logoIn = (accentColor: AccentColor) => {
      const { container, unmount } = render(
        <IntroductionDialog
          introduction={introduction}
          needsFolder={false}
          accentColor={accentColor}
          t={t}
          onChooseFolder={() => undefined}
          onClose={() => undefined}
        />,
      );
      const source = container.ownerDocument
        .querySelector(".introduction img")
        ?.getAttribute("src");
      unmount();
      return source;
    };
    const colors = ["blue", "purple", "red", "orange", "yellow", "green", "graphite"] as const;
    for (const color of colors) expect(logoIn(color)).toContain(`${color}-144`);
    expect(logoIn("pink")).toContain("128x128@2x");
    expect(logoIn("system")).toBe(logoIn("pink"));
  });
});
