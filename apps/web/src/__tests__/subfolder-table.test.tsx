import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { SubfolderTable } from "../components/SubfolderTable";
import { frCatalog } from "../i18n/fr";
import type { FolderRuleDTO, SetSubfolderOverridePayload } from "../types/domain";

afterEach(() => {
  cleanup();
});

const initialRuleFixture: FolderRuleDTO = {
  id: "rule-123",
  folderPath: "/Volumes/Media/Collections",
  folderName: "Collections",
  isEnabled: true,
  targetMode: "subfolders",
  customPrefix: "",
  effectiveDirectPrefix: "Collections",
  separator: "-",
  zeroPadDigits: 1,
  counterScope: "perPrefix",
  mediaFilter: "photosAndVideos",
  lowercaseExtension: false,
  includeNestedSubfolders: true,
  knownPrefixes: [],
  directNextSequencePreview: "Collections-1",
  photoCount: 0,
  discoveredSubfolders: [
    {
      relativePath: "ABC/Prints",
      folderName: "Prints",
      effectivePrefix: "XYZ",
      customPrefix: "XYZ",
      isPaused: false,
      counterScopeOverride: null,
      knownPrefixes: ["Prints", "XYZ"],
      mediaFileCount: 3,
      nextSequencePreview: "XYZ-4",
    },
  ],
  folderTree: [],
  rememberedFolders: {},
};

function StatefulSubfolderHarness({ seedRule }: { seedRule: FolderRuleDTO }) {
  const [rule, setRule] = useState<FolderRuleDTO>(seedRule);
  const [commits, setCommits] = useState<SetSubfolderOverridePayload[]>([]);
  const [resets, setResets] = useState<Array<{ ruleID: string; relativePath: string }>>([]);
  const [revealedPaths, setRevealedPaths] = useState<string[]>([]);

  const handleSaveOverride = (payload: SetSubfolderOverridePayload) => {
    setCommits((prev) => [...prev, payload]);
    setRule((prev) => ({
      ...prev,
      discoveredSubfolders: prev.discoveredSubfolders.map((sub) => {
        if (sub.relativePath !== payload.relativePath) return sub;
        const effective = payload.customPrefix.trim() || sub.folderName;
        return {
          ...sub,
          customPrefix: payload.customPrefix,
          effectivePrefix: effective,
          isPaused: payload.isPaused,
          counterScopeOverride: payload.counterScopeOverride,
          nextSequencePreview: `${effective}-1`,
        };
      }),
    }));
  };

  const handleResetOverride = (ruleID: string, relativePath: string) => {
    setResets((prev) => [...prev, { ruleID, relativePath }]);
    setRule((prev) => ({
      ...prev,
      discoveredSubfolders: prev.discoveredSubfolders.map((sub) =>
        sub.relativePath === relativePath
          ? {
              ...sub,
              customPrefix: "",
              effectivePrefix: sub.folderName,
              isPaused: false,
              counterScopeOverride: null,
              nextSequencePreview: `${sub.folderName}-1`,
            }
          : sub,
      ),
    }));
  };

  return (
    <div>
      <SubfolderTable
        rule={rule}
        t={frCatalog}
        onSaveOverride={handleSaveOverride}
        onResetOverride={handleResetOverride}
        onRevealPath={(p) => setRevealedPaths((prev) => [...prev, p])}
      />
      <output data-testid="commit-log">{JSON.stringify(commits)}</output>
      <output data-testid="reset-log">{JSON.stringify(resets)}</output>
      <output data-testid="reveal-log">{JSON.stringify(revealedPaths)}</output>
    </div>
  );
}

describe("SubfolderTable lot prefix interaction (real stateful execution)", () => {
  it("commits custom lot prefix only on blur/Enter, never polluting prior prefixes on intermediate keystrokes", () => {
    render(<StatefulSubfolderHarness seedRule={initialRuleFixture} />);

    const input = screen.getByLabelText(`${frCatalog.colActiveBatchPrefix} ABC/Prints`);
    fireEvent.change(input, { target: { value: "C" } });
    fireEvent.change(input, { target: { value: "CD" } });
    fireEvent.change(input, { target: { value: " CDE " } });

    expect(JSON.parse(screen.getByTestId("commit-log").textContent ?? "[]")).toEqual([]);

    fireEvent.blur(input);

    const committed = JSON.parse(
      screen.getByTestId("commit-log").textContent ?? "[]",
    ) as SetSubfolderOverridePayload[];
    expect(committed).toEqual([
      {
        ruleID: "rule-123",
        relativePath: "ABC/Prints",
        customPrefix: "CDE",
        isPaused: false,
        counterScopeOverride: null,
      },
    ]);
    expect(screen.getByText("CDE-1")).toBeTruthy();
  });

  it("cancels and reverts prefix edit without saving when pressing Escape", () => {
    render(<StatefulSubfolderHarness seedRule={initialRuleFixture} />);

    const input = screen.getByLabelText(
      `${frCatalog.colActiveBatchPrefix} ABC/Prints`,
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "UNWANTED" } });
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.blur(input);

    expect(JSON.parse(screen.getByTestId("commit-log").textContent ?? "[]")).toEqual([]);
    expect(input.value).toBe("XYZ");
  });

  it("updates counter scope override and resets custom subfolder overrides back to folder name", () => {
    render(<StatefulSubfolderHarness seedRule={initialRuleFixture} />);

    const counterSelect = screen.getByLabelText(`${frCatalog.colCounter} ABC/Prints`);
    fireEvent.change(counterSelect, { target: { value: "perFolder" } });

    const committed = JSON.parse(
      screen.getByTestId("commit-log").textContent ?? "[]",
    ) as SetSubfolderOverridePayload[];
    expect(committed).toEqual([
      {
        ruleID: "rule-123",
        relativePath: "ABC/Prints",
        customPrefix: "XYZ",
        isPaused: false,
        counterScopeOverride: "perFolder",
      },
    ]);

    const resetBtn = screen.getByRole("button", { name: frCatalog.resetOverride });
    fireEvent.click(resetBtn);

    expect(JSON.parse(screen.getByTestId("reset-log").textContent ?? "[]")).toEqual([
      { ruleID: "rule-123", relativePath: "ABC/Prints" },
    ]);
    expect(screen.getByText("Prints-1")).toBeTruthy();
  });

  it("filters subfolders by search query and paused status", () => {
    const multiRule: FolderRuleDTO = {
      ...initialRuleFixture,
      discoveredSubfolders: [
        ...initialRuleFixture.discoveredSubfolders,
        {
          relativePath: "DEF/Archive",
          folderName: "Archive",
          effectivePrefix: "Archive",
          customPrefix: "",
          isPaused: true,
          counterScopeOverride: null,
          knownPrefixes: ["Archive"],
          mediaFileCount: 12,
          nextSequencePreview: "Archive-13",
        },
      ],
    };

    render(<StatefulSubfolderHarness seedRule={multiRule} />);

    const searchInput = screen.getByLabelText(frCatalog.filterSubfoldersPlaceholder);
    fireEvent.change(searchInput, { target: { value: "Archive" } });

    expect(screen.queryByText("ABC/Prints")).toBeNull();
    expect(screen.getByText("DEF/Archive")).toBeTruthy();

    fireEvent.change(searchInput, { target: { value: "" } });
    const filters = within(screen.getByRole("group", { name: frCatalog.subfoldersTitle }));
    fireEvent.click(filters.getByRole("button", { name: frCatalog.filterPaused }));

    expect(screen.queryByText("ABC/Prints")).toBeNull();
    expect(screen.getByText("DEF/Archive")).toBeTruthy();
  });
});
