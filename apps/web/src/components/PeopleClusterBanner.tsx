import { useCallback, useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import { usePeopleAnalysis, type FaceGroup, type ReviewFace } from "../hooks/usePeopleAnalysis";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { ApplyMetadataBatchResultDTO, MediaMetadataDTO, UILanguage } from "../types/domain";
import { errorMessage } from "../utils/errors";
import { countHiddenDuplicateCopies } from "../utils/faceClusterDisplay";
import { DuplicateNotice } from "./people/DuplicateNotice";
import { FaceGroupPill } from "./people/FaceGroupPill";
import { FaceTileStrip } from "./people/FaceTileStrip";
import { PersonNameField } from "./people/PersonNameField";
import { SfIcon } from "./SfIcons";

interface PeopleClusterBannerProps {
  ruleID: string;
  relativeSubfolderPath: string | null;
  items: MediaMetadataDTO[];
  streamingMetadata: boolean;
  knownPeopleNames: string[];
  language: UILanguage;
  t: TranslationCatalog;
  variant: "compact" | "section";
  onQuickLook: (filePath: string) => void;
  onBatchApplied: (result: ApplyMetadataBatchResultDTO, summaryMessage: string) => void;
  onError: (message: string) => void;
}

function dismissKeys(faces: ReviewFace[]): string[] {
  return faces.flatMap(({ dismissKey }) => dismissKey || []);
}

/** The faces that wait for a name, grouped by person. */
export function PeopleClusterBanner({
  ruleID,
  relativeSubfolderPath,
  items,
  streamingMetadata,
  knownPeopleNames,
  language,
  t,
  variant,
  onQuickLook,
  onBatchApplied,
  onError,
}: PeopleClusterBannerProps) {
  const { groups, isAnalyzing, hasLocalPhotos, analyze } = usePeopleAnalysis({
    ruleID,
    relativeSubfolderPath,
    items,
    streamingMetadata,
    onError,
  });
  const [openGroupID, setOpenGroupID] = useState<string | null>(null);
  const [checkedIDs, setCheckedIDs] = useState<Set<string>>(new Set());
  const [newName, setNewName] = useState("");
  const [showCopies, setShowCopies] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const close = useCallback(() => {
    setOpenGroupID(null);
    setNewName("");
    setShowCopies(false);
  }, []);
  useEffect(() => close(), [close, relativeSubfolderPath, ruleID]);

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

  /** Runs the action, closes the group, then reads what is left. */
  const run = async (action: () => Promise<void>) => {
    setIsBusy(true);
    try {
      await action();
      await analyze();
    } catch (error: unknown) {
      onError(errorMessage(error));
    } finally {
      setIsBusy(false);
    }
  };

  const confirm = ({ personName, faces }: FaceGroup) => {
    const chosen = faces.filter(({ id }) => checkedIDs.has(id));
    const name = personName ?? newName.trim();
    if (chosen.length === 0 || !name) return;
    void run(async () => {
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
    void run(async () => {
      await versoBridge.invoke("dismissAISuggestions", { keys });
      close();
    });
  };

  // Beside the photos, an empty banner would only make them jump.
  if (variant === "compact" && groups.length === 0 && !isBusy) return null;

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
    <section
      className={
        variant === "section"
          ? "grouped-tray overview-section people-cluster-card"
          : "people-cluster-banner"
      }
      data-no-window-drag="true"
    >
      <div className="people-cluster-header">
        <div className="people-cluster-title-row">
          <SfIcon name="sparkles" size={15} />
          <strong className="people-cluster-title">{t.peopleClustersHeading}</strong>
          <span className="people-cluster-privacy-pill">{t.peopleClustersLocalBadge}</span>
          {isAnalyzing && <span className="form-row-hint">{t.peopleClustersIndexing}</span>}
        </div>
        <button
          type="button"
          className="btn btn-quiet studio-compact-btn"
          disabled={isAnalyzing || isBusy || !hasLocalPhotos}
          onClick={() => void analyze(true)}
        >
          {t.peopleClusterRescanButton}
        </button>
      </div>

      {groups.length > 0 ? (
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
      ) : (
        !isAnalyzing && <p className="form-row-hint">{t.peopleClusterEmpty}</p>
      )}

      {openGroup && (
        <div className="people-cluster-drawer">
          <div className="people-cluster-drawer-top">
            {openGroup.personName === null ? (
              <PersonNameField
                key={openGroup.id}
                name={newName}
                knownPeople={knownPeopleNames}
                face={openGroup.tiles[0].primary}
                language={language}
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
    </section>
  );
}
