import type { ReactNode } from "react";
import type { TranslationCatalog } from "../../i18n";
import { fill } from "../../i18n/fill";
import type { AnsweredPhotoDTO, UILanguage } from "../../types/domain";
import { parseNaturalDate } from "../../utils/dateParser";
import type { AnswerDraft, AnswerField } from "../../utils/familyAnswers";
import { buildThumbUrl, faceThumbUrl } from "../../utils/thumbUrl";
import { NameInput } from "./NameInput";

interface AnswerCardProps {
  answered: AnsweredPhotoDTO;
  draft: AnswerDraft;
  knownPeople: string[];
  language: UILanguage;
  t: TranslationCatalog;
  onChange: (draft: AnswerDraft) => void;
}

/** The answers about one photo, to correct before they are saved. */
export function AnswerCard({
  answered,
  draft,
  knownPeople,
  language,
  t,
  onChange,
}: AnswerCardProps) {
  const { number, photo } = answered;
  const id = (name: string) => `answer-${number}-${name}`;
  const { when, place } = draft;
  const typedDate = when.value.trim();
  const date = parseNaturalDate(typedDate, language);

  /** What the photo already says, and a way to replace it. */
  const already = ({ current, answer, value }: AnswerField, use: (answer: string) => void) =>
    current && (
      <span className="meta-muted">
        {fill(t.familyAlready, { current })}
        {answer && answer !== current && !value && (
          <>
            {" "}
            <button type="button" className="series-organize-link" onClick={() => use(answer)}>
              {fill(t.familyUseAnswer, { answer })}
            </button>
          </>
        )}
      </span>
    );
  const row = (name: string, label: string, input: ReactNode, note?: ReactNode) => (
    <div className="family-row">
      <label className="settings-row-label" htmlFor={id(name)}>
        {label}
      </label>
      {input}
      {note}
    </div>
  );

  return (
    <section className="grouped-tray family-card" aria-label={photo.filename}>
      <figure className="family-photo">
        <img
          src={buildThumbUrl(photo.filePath, 220, { mtime: photo.modifiedAtUnixMs })}
          alt={photo.filename}
        />
        <figcaption className="meta-muted">
          {number}. {photo.filename}
        </figcaption>
      </figure>
      <div className="family-fields">
        {draft.faces.map((face, index) => {
          const change = (value: string) => {
            const faces = draft.faces.map((other) => (other === face ? { ...face, value } : other));
            onChange({ ...draft, faces });
          };
          return (
            <div key={face.region.id} className="family-face">
              <img src={faceThumbUrl(photo, face.region, 40)} alt="" />
              {row(
                `face-${index}`,
                fill(t.familyFace, { number: index + 1 }),
                <NameInput
                  id={id(`face-${index}`)}
                  value={face.value}
                  knownPeople={knownPeople}
                  onChange={change}
                />,
                already(face, change),
              )}
            </div>
          );
        })}
        {row(
          "others",
          t.familyOthers,
          <NameInput
            id={id("others")}
            value={draft.others}
            knownPeople={knownPeople}
            onChange={(others) => onChange({ ...draft, others })}
          />,
        )}
        {row(
          "when",
          t.familyWhen,
          <input
            id={id("when")}
            type="text"
            className="input-field"
            value={when.value}
            onChange={(event) =>
              onChange({ ...draft, when: { ...when, value: event.target.value } })
            }
          />,
          <>
            {already(when, (value) => onChange({ ...draft, when: { ...when, value } }))}
            {typedDate && (
              <span className="meta-muted">{date ? date.displayLabel : t.familyDateInStory}</span>
            )}
          </>,
        )}
        {row(
          "where",
          t.familyWhere,
          <input
            id={id("where")}
            type="text"
            className="input-field"
            value={place.value}
            onChange={(event) =>
              onChange({ ...draft, place: { ...place, value: event.target.value } })
            }
          />,
          already(place, (value) => onChange({ ...draft, place: { ...place, value } })),
        )}
        {row(
          "story",
          t.familyStory,
          <textarea
            id={id("story")}
            className="studio-textarea"
            rows={2}
            value={draft.story}
            onChange={(event) => onChange({ ...draft, story: event.target.value })}
          />,
          photo.caption?.trim() && (
            <span className="meta-muted">
              {fill(t.familyAddedTo, { current: photo.caption.trim() })}
            </span>
          ),
        )}
      </div>
    </section>
  );
}
