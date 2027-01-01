import { useEffect, useState } from "react";
import { versoBridge } from "../../bridge/client";
import { useAction } from "../../hooks/useAction";
import type { TranslationCatalog } from "../../i18n";
import { fill } from "../../i18n/fill";
import type {
  AnsweredQuestionnaireDTO,
  AnswerSourceDTO,
  ApplyMetadataBatchResultDTO,
  QuestionnaireResultDTO,
  QuestionnaireSummaryDTO,
  UILanguage,
} from "../../types/domain";
import { Dialog } from "../Dialog";
import { DialogError } from "../DialogError";
import { SfIcon } from "../SfIcons";
import { AnswerReviewDialog } from "./AnswerReviewDialog";

/** Same limits as the core. A larger questionnaire does not go through email. */
const PHOTOS_EACH = 50;
const MAX_PHOTOS = 500;

interface FamilyDialogProps {
  filePaths: string[];
  knownPeople: string[];
  language: UILanguage;
  t: TranslationCatalog;
  onCreated: (result: QuestionnaireResultDTO) => void;
  onSaved: (result: ApplyMetadataBatchResultDTO) => void;
  onClose: () => void;
}

/** Asks the family about photos, then reads what they answered. */
export function FamilyDialog({
  filePaths,
  knownPeople,
  language,
  t,
  onCreated,
  onSaved,
  onClose,
}: FamilyDialogProps) {
  const [page, setPage] = useState(true);
  const [pdf, setPdf] = useState(true);
  const [text, setText] = useState("");
  const [made, setMade] = useState<QuestionnaireSummaryDTO[]>([]);
  const [answers, setAnswers] = useState<AnsweredQuestionnaireDTO | null>(null);
  const { running, error, run } = useAction<"create" | "read">();
  const isBusy = running !== null;
  const isTooMany = filePaths.length > MAX_PHOTOS;
  const partCount = Math.ceil(filePaths.length / PHOTOS_EACH);

  useEffect(() => {
    let isClosed = false;
    versoBridge
      .invoke("getQuestionnaires")
      .then((list) => {
        if (!isClosed) setMade(list);
      })
      // Files and texts can still be read.
      .catch(() => undefined);
    return () => {
      isClosed = true;
    };
  }, []);

  const create = () =>
    run("create", async () => {
      const result = await versoBridge.invoke("createQuestionnaire", { filePaths, page, pdf });
      if (result.files.length > 0) onCreated(result);
    });
  const read = (source: AnswerSourceDTO) =>
    run("read", async () => {
      const found = await versoBridge.invoke("readQuestionnaire", { ...source, knownPeople });
      if (found) setAnswers(found);
    });
  const describe = ({ code, createdAt, photoCount }: QuestionnaireSummaryDTO) => {
    const date = new Date(createdAt).toLocaleDateString(language, { dateStyle: "medium" });
    return `${date} · ${fill(t.familyPhotoCount, { count: photoCount })} · ${code}`;
  };

  if (answers) {
    return (
      <AnswerReviewDialog
        answers={answers}
        knownPeople={knownPeople}
        language={language}
        t={t}
        onSaved={onSaved}
        onClose={onClose}
      />
    );
  }

  const form = (label: string, note: string, isChosen: boolean, choose: (on: boolean) => void) => (
    <label className="family-choice">
      <input
        type="checkbox"
        checked={isChosen}
        disabled={isBusy}
        onChange={(event) => choose(event.target.checked)}
      />
      <span>
        <span className="settings-row-label">{label}</span>
        <span className="meta-muted">{note}</span>
      </span>
    </label>
  );

  return (
    <Dialog
      title={t.familyTitle}
      className="alert-dialog trim-dialog"
      busy={isBusy}
      onClose={onClose}
    >
      <h2 className="alert-title overview-heading-with-icon">
        <SfIcon name="person.crop.circle" size={17} />
        <span>{t.familyTitle}</span>
      </h2>
      <p className="alert-body">{t.familyIntro}</p>

      <section className="grouped-tray family-section">
        <h3 className="studio-card-title">
          {t.familyAskHeading} · {fill(t.familyPhotoCount, { count: filePaths.length })}
        </h3>
        {form(t.familyPage, t.familyPageNote, page, setPage)}
        {form(t.familyPdf, t.familyPdfNote, pdf, setPdf)}
        {isTooMany && (
          <p className="studio-date-invalid">{fill(t.familyTooMany, { most: MAX_PHOTOS })}</p>
        )}
        {partCount > 1 && !isTooMany && (
          <p className="meta-muted">
            {fill(t.familyParts, { count: partCount, most: PHOTOS_EACH })}
          </p>
        )}
        <button
          type="button"
          className="btn btn-primary"
          disabled={isBusy || isTooMany || filePaths.length === 0 || !(page || pdf)}
          onClick={() => void create()}
        >
          {running === "create" ? t.familyCreating : t.familyCreate}
        </button>
      </section>

      <section className="grouped-tray family-section">
        <h3 className="studio-card-title">{t.familyReadHeading}</h3>
        <div className="family-line">
          <span className="meta-muted">{t.familyFileNote}</span>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isBusy}
            onClick={() => void read({})}
          >
            {t.familyOpenFile}
          </button>
        </div>
        <div className="family-line">
          <textarea
            className="studio-textarea"
            rows={2}
            aria-label={t.familyPaste}
            placeholder={t.familyPaste}
            value={text}
            disabled={isBusy}
            onChange={(event) => setText(event.target.value)}
          />
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isBusy || !text.trim()}
            onClick={() => void read({ text })}
          >
            {t.familyReadText}
          </button>
        </div>
        {made.length > 0 && (
          <select
            className="select-field"
            aria-label={t.familyPaper}
            value=""
            disabled={isBusy}
            onChange={(event) => void read({ code: event.target.value })}
          >
            <option value="" disabled>
              {t.familyPaper}
            </option>
            {made.map((questionnaire) => (
              <option key={questionnaire.code} value={questionnaire.code}>
                {describe(questionnaire)}
              </option>
            ))}
          </select>
        )}
      </section>

      <DialogError message={error} />
      <div className="alert-buttons">
        <button type="button" className="btn" disabled={isBusy} onClick={onClose}>
          {t.closeAction}
        </button>
      </div>
    </Dialog>
  );
}
