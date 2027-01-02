import { useState } from "react";
import { versoBridge } from "../../bridge/client";
import { useAction } from "../../hooks/useAction";
import { useScopedState } from "../../hooks/useScopedState";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { ApplyMetadataBatchResultDTO, FaceGroupDTO, FaceToNameDTO } from "../../types/domain";
import { DuplicateNotice } from "./DuplicateNotice";
import { FaceGroupPill } from "./FaceGroupPill";
import { FaceTileStrip } from "./FaceTileStrip";
import { PersonNameField } from "./PersonNameField";

interface FaceGroupsProps {
  /** The folder. Another one closes the open group. */
  scope: string;
  groups: FaceGroupDTO[];
  /** Reads which faces still wait for a name. */
  refresh: () => Promise<void>;
  knownPeopleNames: string[];
  t: TranslationCatalog;
  onQuickLook: (filePath: string) => void;
  onBatchApplied: (result: ApplyMetadataBatchResultDTO, summaryMessage: string) => void;
  onError: (message: string) => void;
}

function dismissKeys(faces: FaceToNameDTO[]): string[] {
  return faces.map(({ dismissKey }) => dismissKey);
}

function faceIDs({ tiles }: FaceGroupDTO): string[] {
  return tiles.flat().map(({ id }) => id);
}

/** The same group after a new analysis. The core names it after its best face, which can change. */
function findAgain(opened: FaceGroupDTO, groups: FaceGroupDTO[]): FaceGroupDTO | null {
  const known = new Set(faceIDs(opened));
  return (
    groups.find(({ id }) => id === opened.id) ??
    groups.find(
      (group) =>
        group.personName === opened.personName && faceIDs(group).some((id) => known.has(id)),
    ) ??
    null
  );
}

/** The faces that wait for a name, grouped by person. A click on a group shows its photos. */
export function FaceGroups({
  scope,
  groups,
  refresh,
  knownPeopleNames,
  t,
  onQuickLook,
  onBatchApplied,
  onError,
}: FaceGroupsProps) {
  const [opened, setOpened] = useScopedState<FaceGroupDTO | null>(scope, null);
  const [leftOut, setLeftOut] = useState<Set<string>>(new Set());
  const [newName, setNewName] = useScopedState(scope, "");
  const [showCopies, setShowCopies] = useScopedState(scope, false);
  const { running, run: runAction } = useAction(onError);
  const isBusy = running !== null;

  const close = () => {
    setOpened(null);
    setNewName("");
    setShowCopies(false);
  };

  const namedCount = groups.filter(({ personName }) => personName !== null).length;
  const openGroup = opened && findAgain(opened, groups);
  const openCount = openGroup?.tiles.flat().length ?? 0;
  const checkedIDs = new Set(openGroup ? faceIDs(openGroup).filter((id) => !leftOut.has(id)) : []);
  const checkAll = () => setLeftOut(new Set());
  const toggleGroup = (group: FaceGroupDTO) => {
    close();
    if (group === openGroup) return;
    setOpened(group);
    checkAll();
  };
  const toggleFaces = (ids: string[], isChecked: boolean) =>
    setLeftOut((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (isChecked) next.delete(id);
        else next.add(id);
      }
      return next;
    });

  /** Runs the action, then reads what is left. */
  const run = (name: string, action: () => Promise<void>) =>
    runAction(name, async () => {
      await action();
      await refresh();
    });

  const confirm = ({ personName, tiles }: FaceGroupDTO) => {
    const faces = tiles.flat();
    const chosen = faces.filter(({ id }) => checkedIDs.has(id));
    const name = personName ?? newName.trim();
    if (chosen.length === 0 || !name) return;
    void run("confirm", async () => {
      const result = await versoBridge.invoke("approveFaceSuggestions", {
        approvals: chosen.map(({ filePath, faceRegion }) => ({
          filePath,
          faceRegion: personName === null ? { ...faceRegion, name } : faceRegion,
        })),
      });
      const notice = personName === null ? t.peopleIdentifiedNotice : t.peopleConfirmedNotice;
      const tell = () => onBatchApplied(result, fill(notice, { name, count: result.updatedCount }));
      // The reason is shown, and the choices stay on the screen.
      if (result.updatedCount === 0) return tell();
      // The faces left out are someone else.
      const keys =
        personName === null ? [] : dismissKeys(faces.filter(({ id }) => !checkedIDs.has(id)));
      if (keys.length > 0) {
        await versoBridge.invoke("dismissAISuggestions", { keys, completesLast: true });
      }
      close();
      tell();
    });
  };

  const reject = ({ tiles }: FaceGroupDTO) => {
    const faces = tiles.flat();
    const chosen = faces.filter(({ id }) => checkedIDs.has(id));
    const keys = dismissKeys(chosen.length > 0 ? chosen : faces);
    void run("reject", async () => {
      await versoBridge.invoke("dismissAISuggestions", { keys });
      close();
    });
  };

  const actions = (group: FaceGroupDTO) => (
    <div className="pane-actions">
      <button type="button" className="btn btn-quiet studio-compact-btn" onClick={checkAll}>
        {t.peopleClusterSelectAll}
      </button>
      <button
        type="button"
        className="btn btn-secondary studio-compact-btn"
        disabled={isBusy}
        onClick={() => reject(group)}
      >
        {group.personName === null
          ? t.peopleClusterDismissGroupButton
          : t.peopleClusterNotPersonButton}
      </button>
      <button
        type="button"
        className="btn btn-primary studio-compact-btn"
        disabled={isBusy || checkedIDs.size === 0 || (group.personName === null && !newName.trim())}
        onClick={() => confirm(group)}
      >
        {group.personName === null
          ? t.peopleClusterAssignButton
          : `${t.peopleClusterConfirmButton} « ${group.personName} »`}{" "}
        ({checkedIDs.size})
      </button>
    </div>
  );

  return (
    <>
      <div className="people-cluster-strip">
        {groups.map((group, index) => (
          <FaceGroupPill
            key={group.id}
            group={group}
            fallbackName={`#${index + 1 - namedCount}`}
            isActive={group === openGroup}
            t={t}
            onSelect={() => toggleGroup(group)}
          />
        ))}
      </div>

      {opened && openGroup && (
        <div className="people-cluster-drawer">
          <div className="people-cluster-drawer-top">
            {openGroup.personName === null ? (
              <PersonNameField
                key={opened.id}
                name={newName}
                knownPeople={knownPeopleNames}
                t={t}
                onChange={setNewName}
                onSubmit={() => confirm(openGroup)}
                onCancel={close}
              />
            ) : (
              <strong>
                {openGroup.personName} ? ({checkedIDs.size}/{openCount})
              </strong>
            )}
            {actions(openGroup)}
          </div>

          <DuplicateNotice
            copies={openCount - openGroup.tiles.length}
            total={openCount}
            showCopies={showCopies}
            t={t}
            onToggle={() => setShowCopies(!showCopies)}
          />

          <FaceTileStrip
            tiles={openGroup.tiles}
            showCopies={showCopies}
            checkedIDs={checkedIDs}
            t={t}
            onToggle={toggleFaces}
            onShowCopies={() => setShowCopies(true)}
            onQuickLook={onQuickLook}
          />
        </div>
      )}
    </>
  );
}
