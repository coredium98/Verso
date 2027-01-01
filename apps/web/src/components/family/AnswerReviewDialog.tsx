import { useState } from "react";
import { versoBridge } from "../../bridge/client";
import { useAction } from "../../hooks/useAction";
import { useAnswer } from "../../hooks/useAnswer";
import { useDiscardQuestion } from "../../hooks/useDiscardQuestion";
import type { TranslationCatalog } from "../../i18n";
import { fill } from "../../i18n/fill";
import type {
  AnsweredQuestionnaireDTO,
  ApplyMetadataBatchResultDTO,
  UILanguage,
} from "../../types/domain";
import { mergeEditResults } from "../../utils/photoEdits";
import { Dialog } from "../Dialog";
import { DialogError } from "../DialogError";
import { AnswerCard } from "./AnswerCard";

interface AnswerReviewDialogProps {
  answers: AnsweredQuestionnaireDTO;
  knownPeople: string[];
  language: UILanguage;
  t: TranslationCatalog;
  onSaved: (result: ApplyMetadataBatchResultDTO) => void;
  onClose: () => void;
}

/** Shows the answers of the family. Nothing is written in the photos before the person agrees. */
export function AnswerReviewDialog({
  answers,
  knownPeople,
  language,
  t,
  onSaved,
  onClose,
}: AnswerReviewDialogProps) {
  const [answeredDrafts] = useState(() => answers.photos.map(({ draft }) => draft));
  const [drafts, setDrafts] = useState(answeredDrafts);
  const { close, question } = useDiscardQuestion(drafts !== answeredDrafts, onClose, t);
  const { running, error, run } = useAction<"save">();
  const reviewed = answers.photos.map(({ photo, faces }, index) => ({
    photo,
    faces,
    draft: drafts[index],
  }));
  const { answer: effects, isReading } = useAnswer(
    "reviewAnswers",
    { photos: reviewed },
    { scope: "drafts", change: language },
  );
  const edits = answers.photos.flatMap(({ photo }, index) => {
    const patch = effects?.[index].patch;
    return patch ? [{ filePaths: [photo.filePath], patch }] : [];
  });
  const title = answers.from
    ? fill(t.familyAnswersOf, { name: answers.from })
    : t.familyAnswersTitle;

  const save = () =>
    run("save", async () => {
      // One click is one action: a single undo reverts all of it.
      const undoGroupID = crypto.randomUUID();
      const results: ApplyMetadataBatchResultDTO[] = [];
      for (const edit of edits) {
        results.push(await versoBridge.invoke("applyMetadataBatch", { ...edit, undoGroupID }));
      }
      onSaved(mergeEditResults(results));
    });

  return (
    <Dialog
      title={title}
      className="modal-sheet family-review"
      busy={running !== null}
      onClose={close}
    >
      <h2 className="alert-title">{title}</h2>
      <p className="alert-body">{t.familyReviewNote}</p>
      <div className="family-cards">
        {answers.missingCount > 0 && (
          <p className="meta-muted">{fill(t.familyMissing, { count: answers.missingCount })}</p>
        )}
        {answers.photos.map((answered, index) => (
          <AnswerCard
            key={answered.number}
            answered={answered}
            draft={drafts[index]}
            date={isReading ? undefined : effects?.[index].date}
            knownPeople={knownPeople}
            language={language}
            t={t}
            onChange={(draft) =>
              setDrafts(drafts.map((other, at) => (at === index ? draft : other)))
            }
          />
        ))}
      </div>
      <DialogError message={error} />
      <div className="alert-buttons">
        <button type="button" className="btn" disabled={running !== null} onClick={close}>
          {t.cancelAction}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={running !== null || isReading || edits.length === 0}
          onClick={() => void save()}
        >
          {fill(t.familySave, { count: edits.length })}
        </button>
      </div>
      {question}
    </Dialog>
  );
}
