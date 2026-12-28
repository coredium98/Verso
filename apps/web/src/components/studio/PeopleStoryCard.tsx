import { useState } from "react";
import { replaceLastName, usePeopleSuggestions } from "../../hooks/usePeopleSuggestions";
import type { PhotoDraft } from "../../hooks/usePhotoDraft";
import type { PhotoSuggestions } from "../../hooks/usePhotoSuggestions";
import type { ScanSuggestionKind } from "../../hooks/useScanInsights";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { MediaMetadataDTO, UILanguage } from "../../types/domain";
import { hasAppleServices } from "../../utils/platform";
import { CreateContactModal } from "../CreateContactModal";
import { SfIcon } from "../SfIcons";
import { SuggestionRow } from "./SuggestionRow";

interface PeopleStoryCardProps {
  draft: PhotoDraft;
  suggestions: PhotoSuggestions;
  /** No selected photo has a caption. */
  isCaptionMissing: boolean;
  /** The photo, when only one is selected. */
  single: MediaMetadataDTO | null;
  knownPeople: string[];
  language: UILanguage;
  t: TranslationCatalog;
  onDismissScan: (filePath: string, kind: ScanSuggestionKind) => void;
  onDismiss: (keys: string[]) => void;
  onStatusNotice: (message: string) => void;
}

/** Who is in the photo, and its story. */
export function PeopleStoryCard({
  draft,
  suggestions,
  isCaptionMissing,
  single,
  knownPeople,
  language,
  t,
  onDismissScan,
  onDismiss,
  onStatusNotice,
}: PeopleStoryCardProps) {
  const { people, setPeople, caption, setCaption } = draft;
  const [isListOpen, setIsListOpen] = useState(false);
  const [newContactName, setNewContactName] = useState<string | null>(null);
  const names = usePeopleSuggestions(people, knownPeople);
  const canCreateContact = hasAppleServices() && names.typed.length >= 2 && !names.isContact;
  const { textOnBack, caption: composedCaption } = suggestions;

  const chooseName = (name: string) => {
    setPeople(replaceLastName(people, name));
    setIsListOpen(false);
  };

  return (
    <>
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
          {isListOpen && (names.suggestions.length > 0 || canCreateContact) && (
            <div className="studio-place-dropdown">
              {names.suggestions.map(({ name, isContact }) => (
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
              {canCreateContact && (
                <button
                  type="button"
                  className="studio-place-option create-contact-option"
                  data-testid="studio-create-contact-btn"
                  onMouseDown={(event) => {
                    event.preventDefault();
                    setIsListOpen(false);
                    setNewContactName(names.typed);
                  }}
                >
                  <span className="studio-place-option-label">
                    + {fill(t.createContactButtonLabel, { name: names.typed })}
                  </span>
                  <span className="studio-place-source">{t.faceModalContactsHint}</span>
                </button>
              )}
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
            onAccept={() => setCaption(textOnBack.text)}
            onDismiss={() => onDismissScan(textOnBack.filePath, "ocr_story")}
          >
            <strong>« {textOnBack.text} »</strong>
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
      </div>

      {newContactName !== null && (
        <CreateContactModal
          initialName={newContactName}
          photoFilePath={single?.filePath ?? null}
          photoMtimeMs={single?.modifiedAtUnixMs}
          faceCrop={single?.faceRegions?.[0] ?? null}
          language={language}
          t={t}
          onCreated={({ displayName, alreadyExists }) => {
            setNewContactName(null);
            chooseName(displayName);
            names.addContact(displayName);
            const notice = alreadyExists
              ? t.createContactExistsNotice
              : t.createContactCreatedNotice;
            onStatusNotice(fill(notice, { name: displayName }));
          }}
          onClose={() => setNewContactName(null)}
        />
      )}
    </>
  );
}
