import { useState, type ReactNode } from "react";
import { replaceLastName, usePeopleSuggestions } from "../../hooks/usePeopleSuggestions";
import type { PhotoDraft } from "../../hooks/usePhotoDraft";
import type { TranslationCatalog } from "../../i18n/types";
import type { PhotoSuggestionsDTO } from "../../types/domain";
import { SfIcon } from "../SfIcons";
import { SuggestionRow } from "./SuggestionRow";

interface PeopleStoryCardProps {
  draft: PhotoDraft;
  suggestions: PhotoSuggestionsDTO;
  /** No selected photo has a caption. */
  isCaptionMissing: boolean;
  knownPeople: string[];
  t: TranslationCatalog;
  onDismiss: (keys: string[]) => void;
  /** What can write the story. */
  children?: ReactNode;
}

/** Who is in the photo, and its story. */
export function PeopleStoryCard({
  draft,
  suggestions,
  isCaptionMissing,
  knownPeople,
  t,
  onDismiss,
  children,
}: PeopleStoryCardProps) {
  const { people, setPeople, caption, setCaption } = draft;
  const [isListOpen, setIsListOpen] = useState(false);
  const names = usePeopleSuggestions(people, knownPeople);
  const { textOnBack, caption: composedCaption } = suggestions;

  const chooseName = (name: string) => {
    setPeople(replaceLastName(people, name));
    setIsListOpen(false);
  };

  return (
    <div className="grouped-tray studio-card">
      <div className="studio-card-title">
        <SfIcon name="person.crop.circle" size={14} />
        <span>{t.studioWhoWhatHeading}</span>
      </div>
      <div className="studio-place-search">
        <input
          type="text"
          className="input-field"
          style={{ width: "100%" }}
          placeholder={t.studioPeoplePlaceholder}
          value={people}
          onFocus={() => setIsListOpen(true)}
          onBlur={() => window.setTimeout(() => setIsListOpen(false), 160)}
          onChange={(event) => {
            setPeople(event.target.value);
            setIsListOpen(true);
          }}
        />
        {isListOpen && names.length > 0 && (
          <div className="studio-place-dropdown">
            {names.map(({ name, isContact }) => (
              <button
                key={name}
                type="button"
                className="studio-place-option"
                onMouseDown={(event) => {
                  event.preventDefault();
                  chooseName(name);
                }}
              >
                <span className="studio-place-option-label">{name}</span>
                <span className="studio-place-source">
                  {isContact ? t.faceModalContactsHint : t.folderSourceLabel}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      <textarea
        className="studio-textarea"
        rows={3}
        placeholder={t.studioCaptionPlaceholder}
        value={caption}
        onChange={(event) => setCaption(event.target.value)}
      />

      {!caption.trim() && isCaptionMissing && textOnBack ? (
        <SuggestionRow
          t={t}
          testID="ocr-story-suggestion"
          label={t.suggestionVersoTextLabel}
          acceptLabel={t.suggestionInsertAction}
          onAccept={() => setCaption(textOnBack.caption)}
          onDismiss={() => onDismiss([textOnBack.dismissKey])}
        >
          <strong>« {textOnBack.caption} »</strong>
        </SuggestionRow>
      ) : !caption.trim() && isCaptionMissing && composedCaption ? (
        <SuggestionRow
          t={t}
          testID="ai-caption-suggestion"
          acceptTestID="insert-ai-caption-btn"
          label={t.suggestionCaptionLabel}
          acceptLabel={t.suggestionInsertAction}
          onAccept={() => setCaption(composedCaption.caption)}
          onDismiss={() => onDismiss([composedCaption.dismissKey])}
        >
          <strong>« {composedCaption.caption} »</strong>
        </SuggestionRow>
      ) : null}
      {children}
    </div>
  );
}
