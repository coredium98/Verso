import { useCallback, useEffect, useState } from "react";
import { versoBridge } from "./bridge/client";
import { ActivityAndInspector } from "./components/ActivityAndInspector";
import { RuleWorkbench } from "./components/RuleWorkbench";
import { Sidebar } from "./components/Sidebar";
import { getCatalog } from "./i18n";
import type {
  AppSnapshot,
  MediaMetadataDTO,
  RenameRecordDTO,
  SetSubfolderOverridePayload,
  UILanguage,
  UpdateRulePayload,
} from "./types/domain";

export function App() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [selectedRuleID, setSelectedRuleID] = useState<string | null>(null);
  const [selectedActivityID, setSelectedActivityID] = useState<string | null>(null);
  const [inspectedMetadata, setInspectedMetadata] = useState<MediaMetadataDTO | null>(null);

  const applySnapshot = useCallback((next: AppSnapshot) => {
    setSnapshot(next);
    setSelectedRuleID((prev) => {
      if (prev && next.rules.some((r) => r.id === prev)) {
        return prev;
      }
      return next.rules[0]?.id ?? null;
    });
  }, []);

  useEffect(() => {
    void versoBridge.invoke("getSnapshot").then(applySnapshot);
    const unsubscribe = versoBridge.subscribe(applySnapshot);
    return unsubscribe;
  }, [applySnapshot]);

  const handleAddFolder = async () => {
    const prevIDs = new Set(snapshot?.rules.map((r) => r.id) ?? []);
    const next = await versoBridge.invoke("pickAndAddFolder", { targetMode: "subfolders" });
    applySnapshot(next);
    const created = next.rules.find((r) => !prevIDs.has(r.id));
    if (created) {
      setSelectedRuleID(created.id);
    }
  };

  const handleUpdateRule = async (payload: UpdateRulePayload) => {
    const next = await versoBridge.invoke("updateRule", payload);
    applySnapshot(next);
  };

  const handleRemoveRule = async (ruleID: string) => {
    const next = await versoBridge.invoke("removeRule", { ruleID });
    applySnapshot(next);
  };

  const handleScanNow = async (ruleID: string) => {
    const next = await versoBridge.invoke("scanRuleNow", { ruleID });
    applySnapshot(next);
  };

  const handleSaveSubfolderOverride = async (payload: SetSubfolderOverridePayload) => {
    const next = await versoBridge.invoke("setSubfolderOverride", payload);
    applySnapshot(next);
  };

  const handleResetSubfolderOverride = async (ruleID: string, relativePath: string) => {
    const next = await versoBridge.invoke("removeSubfolderOverride", { ruleID, relativePath });
    applySnapshot(next);
  };

  const handleToggleGlobalPause = async () => {
    if (!snapshot) return;
    const next = await versoBridge.invoke("setGlobalPause", {
      paused: !snapshot.isGloballyPaused,
    });
    applySnapshot(next);
  };

  const handleToggleLaunchAtLogin = async (enabled: boolean) => {
    const next = await versoBridge.invoke("setLaunchAtLogin", { enabled });
    applySnapshot(next);
  };

  const handleChangeLanguage = async (language: UILanguage) => {
    const next = await versoBridge.invoke("setLanguage", { language });
    applySnapshot(next);
  };

  const handleSelectActivity = async (record: RenameRecordDTO) => {
    setSelectedActivityID(record.id);
    const meta = await versoBridge.invoke("inspectMedia", { filePath: record.destinationPath });
    setInspectedMetadata(meta);
  };

  const handleClearActivity = async () => {
    const next = await versoBridge.invoke("clearActivity");
    applySnapshot(next);
    setSelectedActivityID(null);
    setInspectedMetadata(null);
  };

  const handleRevealPath = async (path: string) => {
    await versoBridge.invoke("revealInFinder", { path });
  };

  if (!snapshot) {
    return <div className="workbench-shell" />;
  }

  const t = getCatalog(snapshot.uiLanguage);
  const selectedRule =
    snapshot.rules.find((r) => r.id === selectedRuleID) ?? snapshot.rules[0] ?? null;

  return (
    <div className="workbench-shell">
      <Sidebar
        snapshot={snapshot}
        t={t}
        selectedRuleID={selectedRule?.id ?? null}
        onSelectRule={setSelectedRuleID}
        onAddFolder={handleAddFolder}
        onToggleGlobalPause={handleToggleGlobalPause}
        onToggleLaunchAtLogin={handleToggleLaunchAtLogin}
        onChangeLanguage={handleChangeLanguage}
      />
      <RuleWorkbench
        rule={selectedRule}
        t={t}
        onAddFolder={handleAddFolder}
        onUpdateRule={handleUpdateRule}
        onRemoveRule={handleRemoveRule}
        onScanNow={handleScanNow}
        onRevealPath={handleRevealPath}
        onSaveSubfolderOverride={handleSaveSubfolderOverride}
        onResetSubfolderOverride={handleResetSubfolderOverride}
      />
      <ActivityAndInspector
        activity={snapshot.recentActivity}
        selectedActivityID={selectedActivityID}
        inspectedMetadata={inspectedMetadata}
        t={t}
        onSelectActivity={handleSelectActivity}
        onClearActivity={handleClearActivity}
        onRevealPath={handleRevealPath}
      />
    </div>
  );
}
