import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SubfolderTable } from "../components/SubfolderTable";
import { frCatalog } from "../i18n/fr";
import type { FolderRuleDTO } from "../types/domain";

afterEach(() => {
  cleanup();
});

const sampleRule: FolderRuleDTO = {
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
};

describe("SubfolderTable lot prefix interaction", () => {
  it("commits custom lot prefix only on blur/Enter, never polluting prior prefixes on intermediate keystrokes", () => {
    const onSaveOverride = vi.fn();
    const onResetOverride = vi.fn();
    const onRevealPath = vi.fn();

    render(
      <SubfolderTable
        rule={sampleRule}
        t={frCatalog}
        onSaveOverride={onSaveOverride}
        onResetOverride={onResetOverride}
        onRevealPath={onRevealPath}
      />,
    );

    const input = screen.getByLabelText(`${frCatalog.colActiveBatchPrefix} ABC/Prints`);
    fireEvent.change(input, { target: { value: "C" } });
    fireEvent.change(input, { target: { value: "CD" } });
    fireEvent.change(input, { target: { value: " CDE " } });

    expect(onSaveOverride).not.toHaveBeenCalled();

    fireEvent.blur(input);

    expect(onSaveOverride).toHaveBeenCalledTimes(1);
    expect(onSaveOverride).toHaveBeenCalledWith({
      ruleID: "rule-123",
      relativePath: "ABC/Prints",
      customPrefix: "CDE",
      isPaused: false,
      counterScopeOverride: null,
    });
  });

  it("cancels and reverts prefix edit without saving when pressing Escape (Apple HIG Keyboards)", () => {
    const onSaveOverride = vi.fn();

    render(
      <SubfolderTable
        rule={sampleRule}
        t={frCatalog}
        onSaveOverride={onSaveOverride}
        onResetOverride={vi.fn()}
        onRevealPath={vi.fn()}
      />,
    );

    const input = screen.getByLabelText(
      `${frCatalog.colActiveBatchPrefix} ABC/Prints`,
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "UNWANTED" } });
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.blur(input);

    expect(onSaveOverride).not.toHaveBeenCalled();
    expect(input.value).toBe("XYZ");
  });

  it("updates counter scope override and supports resetting custom subfolder overrides", () => {
    const onSaveOverride = vi.fn();
    const onResetOverride = vi.fn();

    render(
      <SubfolderTable
        rule={sampleRule}
        t={frCatalog}
        onSaveOverride={onSaveOverride}
        onResetOverride={onResetOverride}
        onRevealPath={vi.fn()}
      />,
    );

    const counterSelect = screen.getByLabelText(`${frCatalog.colCounter} ABC/Prints`);
    fireEvent.change(counterSelect, { target: { value: "perFolder" } });

    expect(onSaveOverride).toHaveBeenCalledWith({
      ruleID: "rule-123",
      relativePath: "ABC/Prints",
      customPrefix: "XYZ",
      isPaused: false,
      counterScopeOverride: "perFolder",
    });

    const resetBtn = screen.getByRole("button", { name: frCatalog.resetOverride });
    fireEvent.click(resetBtn);
    expect(onResetOverride).toHaveBeenCalledWith("rule-123", "ABC/Prints");
  });

  it("filters subfolders by search query and paused status", () => {
    const multiRule: FolderRuleDTO = {
      ...sampleRule,
      discoveredSubfolders: [
        ...sampleRule.discoveredSubfolders,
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

    render(
      <SubfolderTable
        rule={multiRule}
        t={frCatalog}
        onSaveOverride={vi.fn()}
        onResetOverride={vi.fn()}
        onRevealPath={vi.fn()}
      />,
    );

    const searchInput = screen.getByLabelText(frCatalog.filterSubfoldersPlaceholder);
    fireEvent.change(searchInput, { target: { value: "Archive" } });

    expect(screen.queryByText("ABC/Prints")).toBeNull();
    expect(screen.getByText("DEF/Archive")).toBeTruthy();

    fireEvent.change(searchInput, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: frCatalog.filterPaused }));

    expect(screen.queryByText("ABC/Prints")).toBeNull();
    expect(screen.getByText("DEF/Archive")).toBeTruthy();
  });
});
