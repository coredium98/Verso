import type { ReactNode } from "react";
import type { TranslationCatalog } from "../../i18n";
import { fill } from "../../i18n/fill";
import type {
  AnswerDraftDTO,
  AnsweredPhotoDTO,
  TypedDateDTO,
  UILanguage,
} from "../../types/domain";
import { formatExistingExifDate } from "../../utils/photoDate";
import { photoPlace } from "../../utils/photoFields";
import { buildThumbUrl, faceThumbUrl } from "../../utils/thumbUrl";
import { NameInput } from "./NameInput";

interface AnswerCardProps {
  answered: AnsweredPhotoDTO;
  draft: AnswerDraftDTO;
  /** What Verso understands of the date: `undefined` until it is known. */
  date?: TypedDateDTO | null;
  knownPeople: string[];
  language: UILanguage;
  t: TranslationCatalog;
  onChange: (draft: AnswerDraftDTO) => void;
}

/** The answers about one photo, to correct before they are saved. */
export function AnswerCard({
  answered,
  draft,
  date,
  knownPeople,
  language,
  t,
  onChange,
}: AnswerCardProps) {
  const { number, photo } = answered;
  const id = (name: string) => `answer-${number}-${name}`;
  const { when, place } = draft;

  /** What the photo already says, and a way to replace it. */
  const already = (
    current: string | null,
    answer: string,
    value: string,
    use: (answer: string) => void,
  ) =>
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
        {answered.faces.map((face, index) => {
          const name = draft.faces[index];
          const change = (value: string) =>
            onChange({
              ...draft,
              faces: draft.faces.map((other, at) => (at === index ? value : other)),
            });
          return (
            <div key={face.id} className="family-face">
              <img src={faceThumbUrl(photo, face, 40)} alt="" />
              {row(
                `face-${index}`,
                fill(t.familyFace, { number: index + 1 }),
                <NameInput
                  id={id(`face-${index}`)}
                  value={name}
                  knownPeople={knownPeople}
                  onChange={change}
                />,
                already(answered.currentNames[index], face.name, name, change),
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
            value={when}
            onChange={(event) => onChange({ ...draft, when: event.target.value })}
          />,
          <>
            {already(
              formatExistingExifDate(photo.captureDateRaw, language),
              answered.when,
              when,
              (value) => onChange({ ...draft, when: value }),
            )}
            {when.trim() && date !== undefined && (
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
            value={place}
            onChange={(event) => onChange({ ...draft, place: event.target.value })}
          />,
          already(photoPlace(photo), answered.place, place, (value) =>
            onChange({ ...draft, place: value }),
          ),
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
