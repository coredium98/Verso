import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type {
  CopiesToMergeDTO,
  DuplicateScanGroupDTO,
  DuplicateScanMemberDTO,
  MergePlanDTO,
  UILanguage,
  WrittenDetailDTO,
} from "../types/domain";
import { describeCopy, describeDetail } from "../utils/duplicates";
import { buildThumbUrl } from "../utils/thumbUrl";
import { CompareDialog } from "./CompareDialog";
import { Dialog } from "./Dialog";
import { SfIcon } from "./SfIcons";

interface MergeDialogProps {
  /** The groups to merge together. With only one, the person can choose the photos that stay. */
  groups: DuplicateScanGroupDTO[];
  busy: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  onConfirm: (groups: CopiesToMergeDTO[]) => void;
  onClose: () => void;
}

const isSame = (a: WrittenDetailDTO, b: WrittenDetailDTO) => a.kind === b.kind && a.text === b.text;
const keyOf = (copies: CopiesToMergeDTO) => JSON.stringify(copies);
/** The same photos kept and left, whatever the answers. */
const choiceOf = ({ keep, leave }: CopiesToMergeDTO) => JSON.stringify([keep, leave]);

/** One photo of each group stays and receives what the others say. Nothing is done before the
 * person confirms, and two copies that contradict each other are a question. */
export function MergeDialog({ groups, busy, language, t, onConfirm, onClose }: MergeDialogProps) {
  const [kept, setKept] = useState<Set<string>>(() => {
    const members = groups.flatMap((group) => group.members);
    return new Set(members.filter((copy) => copy.isRecommendedMaster).map((copy) => copy.filePath));
  });
  const [answers, setAnswers] = useState<Record<string, WrittenDetailDTO[]>>({});
  const [included, setIncluded] = useState<Record<string, boolean>>({});
  const [plans, setPlans] = useState<Record<string, MergePlanDTO>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [enlarged, setEnlarged] = useState<DuplicateScanMemberDTO | null>(null);

  const isAlone = groups.length === 1;
  const merges = groups.map((group) => {
    const paths = group.members.map(({ filePath }) => filePath);
    const copies: CopiesToMergeDTO = {
      keep: paths.filter((path) => kept.has(path)),
      leave: paths.filter((path) => !kept.has(path)),
      answers: answers[group.groupID] ?? [],
    };
    const plan = plans[keyOf(copies)];
    // While an answer is worked out, the questions stay on screen: the next click is never lost.
    return { group, copies, plan, shown: plan ?? plans[choiceOf(copies)] };
  });
  const unknown = JSON.stringify(merges.filter(({ plan }) => !plan).map(({ copies }) => copies));

  // Each choice is asked about once: the answer to an earlier one never takes its place.
  useEffect(() => {
    const asked = JSON.parse(unknown) as CopiesToMergeDTO[];
    if (asked.length === 0) return;
    let isCurrent = true;
    versoBridge.invoke("planDuplicateMerges", { groups: asked }).then(
      (found) => {
        if (!isCurrent) return;
        const known = asked.flatMap((copies, at) => [
          [keyOf(copies), found[at]] as const,
          [choiceOf(copies), found[at]] as const,
        ]);
        setPlans((current) => ({ ...current, ...Object.fromEntries(known) }));
      },
      (error: unknown) => isCurrent && setProblem(String(error)),
    );
    return () => {
      isCurrent = false;
    };
  }, [unknown]);

  const toggle = (set: Set<string>, item: string, isIn: boolean) => {
    const next = new Set(set);
    if (isIn) next.add(item);
    else next.delete(item);
    return next;
  };
  const answer = (groupID: string, question: WrittenDetailDTO[], choice: WrittenDetailDTO) =>
    setAnswers((current) => {
      const others = (current[groupID] ?? []).filter(
        (old) => !question.some((q) => isSame(q, old)),
      );
      return { ...current, [groupID]: [...others, choice] };
    });

  // Photos that may be different only leave when the person says so.
  const isIncluded = ({ group, shown }: (typeof merges)[number]) =>
    isAlone || (included[group.groupID] ?? !shown?.mayDiffer);
  const ready = merges.filter((merge) => merge.plan?.isReady && isIncluded(merge));
  const result = ({ group, copies, shown }: (typeof merges)[number]) => (
    <MergeResult
      group={group}
      plan={shown}
      answers={copies.answers}
      busy={busy}
      language={language}
      t={t}
      onAnswer={(question, choice) => answer(group.groupID, question, choice)}
    />
  );

  return (
    <Dialog
      title={t.duplicatesMergeTitle}
      className="alert-dialog merge-dialog"
      testID="merge-dialog"
      busy={busy}
      onClose={onClose}
    >
      <h2 className="alert-title">{t.duplicatesMergeTitle}</h2>
      <p className="muted-note">{t.duplicatesMergeNote}</p>
      {isAlone ? (
        <>
          <div className={`merge-copies ${groups[0].members.length === 2 ? "is-pair" : ""}`}>
            {groups[0].members.map((copy) => {
              const { filePath, filename, modifiedAtUnixMs, isRecommendedMaster, details } = copy;
              const isKept = kept.has(filePath);
              return (
                <div key={filePath} className={`merge-copy ${isKept ? "" : "is-leaving"}`}>
                  <button
                    type="button"
                    className="merge-enlarge"
                    title={fill(t.duplicatesEnlarge, { name: filename })}
                    onClick={() => setEnlarged(copy)}
                  >
                    <img
                      src={buildThumbUrl(filePath, 480, { mtime: modifiedAtUnixMs })}
                      alt={fill(t.duplicatesEnlarge, { name: filename })}
                    />
                  </button>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      aria-label={fill(t.duplicatesKeepPhoto, { name: filename })}
                      checked={isKept}
                      disabled={busy}
                      onChange={({ target }) =>
                        setKept((current) => toggle(current, filePath, target.checked))
                      }
                    />
                    <strong className="merge-name" title={filename}>
                      {filename}
                    </strong>
                  </label>
                  {isRecommendedMaster && (
                    <span className="merge-best">
                      <SfIcon name="checkmark" size={12} /> {t.overviewDuplicateMasterBadge}
                    </span>
                  )}
                  <span className="form-row-hint">{describeCopy(copy, language, t)}</span>
                  {details.length > 0 && (
                    <span className="form-row-hint">
                      {details.map((detail) => describeDetail(detail, language, t)).join(" · ")}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          {merges.map((merge) => (
            <div key={merge.group.groupID}>{result(merge)}</div>
          ))}
        </>
      ) : (
        <ul className="merge-groups">
          {merges.map((merge) => {
            const { groupID, members } = merge.group;
            const isIn = isIncluded(merge);
            const [best, ...others] = [...members].sort(
              (a, b) => Number(kept.has(b.filePath)) - Number(kept.has(a.filePath)),
            );
            return (
              <li key={groupID} className="merge-group">
                <input
                  type="checkbox"
                  aria-label={fill(t.duplicatesMergeGroup, { name: best.filename })}
                  checked={isIn}
                  disabled={busy}
                  onChange={({ target }) =>
                    setIncluded((current) => ({ ...current, [groupID]: target.checked }))
                  }
                />
                <div className="merge-pictures">
                  {[best, ...others].map((copy) => (
                    <button
                      key={copy.filePath}
                      type="button"
                      className="merge-enlarge"
                      title={fill(t.duplicatesEnlarge, { name: copy.filename })}
                      onClick={() => setEnlarged(copy)}
                    >
                      <img
                        src={buildThumbUrl(copy.filePath, 160, { mtime: copy.modifiedAtUnixMs })}
                        alt={fill(t.duplicatesEnlarge, { name: copy.filename })}
                        className={isIn && !kept.has(copy.filePath) ? "is-leaving" : ""}
                      />
                    </button>
                  ))}
                </div>
                <div className="merge-text">
                  <strong className="merge-name" title={best.filename}>
                    {isIn ? fill(t.duplicatesKeepPhoto, { name: best.filename }) : best.filename}
                  </strong>
                  {isIn ? result(merge) : merge.shown?.mayDiffer && <MayDiffer t={t} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {problem && (
        <p className="dialog-error" role="alert">
          {problem}
        </p>
      )}
      {enlarged && (
        <CompareDialog
          copies={groups.find(({ members }) => members.includes(enlarged))?.members ?? [enlarged]}
          first={enlarged.filePath}
          language={language}
          t={t}
          onClose={() => setEnlarged(null)}
        />
      )}
      <div className="alert-buttons">
        <button type="button" className="btn" disabled={busy} onClick={onClose}>
          {t.cancelAction}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-default-action
          disabled={busy || ready.length === 0}
          onClick={() => onConfirm(ready.map(({ copies }) => copies))}
        >
          {busy
            ? t.duplicatesMerging
            : isAlone || ready.length === 0
              ? t.duplicatesMergeConfirm
              : fill(t.duplicatesMergeGroupsConfirm, { count: ready.length })}
        </button>
      </div>
    </Dialog>
  );
}

interface MergeResultProps {
  group: DuplicateScanGroupDTO;
  /** Not known yet while the photos are read. */
  plan: MergePlanDTO | undefined;
  answers: WrittenDetailDTO[];
  busy: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  onAnswer: (question: WrittenDetailDTO[], choice: WrittenDetailDTO) => void;
}

function MayDiffer({ t }: { t: TranslationCatalog }) {
  return (
    <p className="merge-warning" role="status">
      {t.duplicatesMayDiffer}
    </p>
  );
}

/** What the photo that stays receives, and what the person must decide first. */
function MergeResult({ group, plan, answers, busy, language, t, onAnswer }: MergeResultProps) {
  if (!plan) return <p className="form-row-hint">{t.duplicatesReading}</p>;
  const list = (details: WrittenDetailDTO[]) =>
    details.map((detail) => describeDetail(detail, language, t)).join(" · ");
  return (
    <div className="merge-result">
      {plan.mayDiffer && <MayDiffer t={t} />}
      {plan.isExact && (
        <p className="merge-best">
          <SfIcon name="checkmark" size={12} /> {t.duplicatesExactCopy}
        </p>
      )}
      {plan.questions.map((question) => {
        const { kind } = question[0];
        const title = kind === "date" ? t.duplicatesWhichDate : t.duplicatesWhichPlace;
        return (
          <fieldset key={kind} className="merge-question" disabled={busy}>
            <legend>{title}</legend>
            {question.map((choice) => (
              <label key={choice.text} className="checkbox-label">
                <input
                  type="radio"
                  name={`${group.groupID}:${kind}`}
                  checked={answers.some((known) => isSame(known, choice))}
                  onChange={() => onAnswer(question, choice)}
                />
                {describeDetail(choice, language, t)}
              </label>
            ))}
          </fieldset>
        );
      })}
      {plan.added.length > 0 && (
        <p role="status">{fill(t.duplicatesReceives, { details: list(plan.added) })}</p>
      )}
      {plan.isReady && plan.added.length === 0 && (
        <p className="form-row-hint" role="status">
          {t.duplicatesNothingToAdd}
        </p>
      )}
      {plan.lost.length > 0 && (
        <p className="dialog-error" role="status">
          {fill(t.duplicatesLostDetails, { details: list(plan.lost) })}
        </p>
      )}
      {plan.unread.length > 0 && (
        <p className="dialog-error" role="status">
          {fill(t.duplicatesUnread, { name: plan.unread.join(", ") })}
        </p>
      )}
    </div>
  );
}
