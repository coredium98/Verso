import { useState } from "react";
import { versoBridge } from "../../bridge/client";
import { useAction } from "../../hooks/useAction";
import type { FaceGroup, PeopleAnalysis, ReviewFace } from "../../hooks/usePeopleAnalysis";
import { useScopedState } from "../../hooks/useScopedState";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { ApplyMetadataBatchResultDTO } from "../../types/domain";
import { countHiddenDuplicateCopies } from "../../utils/faceClusterDisplay";
import { DuplicateNotice } from "./DuplicateNotice";
import { FaceGroupPill } from "./FaceGroupPill";
import { FaceTileStrip } from "./FaceTileStrip";
import { PersonNameField } from "./PersonNameField";

interface FaceGroupsProps {
  people: PeopleAnalysis;
  knownPeopleNames: string[];
  t: TranslationCatalog;
  onQuickLook: (filePath: string) => void;
  onBatchApplied: (result: ApplyMetadataBatchResultDTO, summaryMessage: string) => void;
  onError: (message: string) => void;
}

function dismissKeys(faces: ReviewFace[]): string[] {
  return faces.flatMap(({ dismissKey }) => dismissKey || []);
}

/** The faces that wait for a name, grouped by person. A click on a group shows its photos. */
export function FaceGroups({
  people,
  knownPeopleNames,
  t,
  onQuickLook,
  onBatchApplied,
  onError,
}: FaceGroupsProps) {
  const { scope, groups, analyze } = people;
  const [openGroupID, setOpenGroupID] = useScopedState<string | null>(scope, null);
  const [checkedIDs, setCheckedIDs] = useState<Set<string>>(new Set());
  const [newName, setNewName] = useScopedState(scope, "");
  const [showCopies, setShowCopies] = useScopedState(scope, false);
  const { running, run: runAction } = useAction(onError);
  const isBusy = running !== null;

  const close = () => {
    setOpenGroupID(null);
    setNewName("");
    setShowCopies(false);
  };

  const namedCount = groups.filter(({ personName }) => personName !== null).length;
  const openGroup = groups.find((group) => group.id === openGroupID) ?? null;
  const checkAll = (group: FaceGroup) => setCheckedIDs(new Set(group.faces.map(({ id }) => id)));
  const toggleGroup = (group: FaceGroup) => {
    close();
    if (group.id === openGroupID) return;
    setOpenGroupID(group.id);
    checkAll(group);
  };
  const toggleFaces = (ids: string[], isChecked: boolean) =>
    setCheckedIDs((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (isChecked) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  /** Runs the action, then reads what is left. */
  const run = (name: string, action: () => Promise<void>) =>
    runAction(name, async () => {
      await action();
      await analyze();
    });

  const confirm = ({ personName, faces }: FaceGroup) => {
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
      // The faces left out are someone else.
      const keys =
        personName === null ? [] : dismissKeys(faces.filter(({ id }) => !checkedIDs.has(id)));
      if (keys.length > 0) await versoBridge.invoke("dismissAISuggestions", { keys });
      close();
      const notice = personName === null ? t.peopleIdentifiedNotice : t.peopleConfirmedNotice;
      onBatchApplied(result, fill(notice, { name, count: result.updatedCount }));
    });
  };

  const reject = ({ faces }: FaceGroup) => {
    const chosen = faces.filter(({ id }) => checkedIDs.has(id));
    const keys = dismissKeys(chosen.length > 0 ? chosen : faces);
    if (keys.length === 0) return;
    void run("reject", async () => {
      await versoBridge.invoke("dismissAISuggestions", { keys });
      close();
    });
  };

  const actions = (group: FaceGroup) => (
    <div className="pane-actions">
      <button
        type="button"
        className="btn btn-quiet studio-compact-btn"
        onClick={() => checkAll(group)}
      >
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
            isActive={group.id === openGroupID}
            t={t}
            onSelect={() => toggleGroup(group)}
          />
        ))}
      </div>

      {openGroup && (
        <div className="people-cluster-drawer">
          <div className="people-cluster-drawer-top">
            {openGroup.personName === null ? (
              <PersonNameField
                key={openGroup.id}
                name={newName}
                knownPeople={knownPeopleNames}
                face={openGroup.tiles[0].primary}
                t={t}
                onChange={setNewName}
                onSubmit={() => confirm(openGroup)}
                onCancel={close}
              />
            ) : (
              <strong>
                {openGroup.personName} ? ({checkedIDs.size}/{openGroup.faces.length})
              </strong>
            )}
            {actions(openGroup)}
          </div>

          <DuplicateNotice
            copies={countHiddenDuplicateCopies(openGroup.tiles)}
            total={openGroup.faces.length}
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
