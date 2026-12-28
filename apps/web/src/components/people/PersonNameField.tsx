import { useMemo, useState } from "react";
import { useContactSearch } from "../../hooks/useContactSearch";
import type { ReviewFace } from "../../hooks/usePeopleAnalysis";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { UILanguage } from "../../types/domain";
import { uniqueNames } from "../../utils/photoFields";
import { hasAppleServices } from "../../utils/platform";
import { CreateContactModal } from "../CreateContactModal";
import { SfIcon } from "../SfIcons";

const MAX_SUGGESTIONS = 8;

interface PersonNameFieldProps {
  name: string;
  knownPeople: string[];
  /** The face to use as the picture of a new contact. */
  face: ReviewFace;
  language: UILanguage;
  t: TranslationCatalog;
  onChange: (name: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

/** Asks who a face is, with the people of the folder and of Contacts. */
export function PersonNameField({
  name,
  knownPeople,
  face,
  language,
  t,
  onChange,
  onSubmit,
  onCancel,
}: PersonNameFieldProps) {
  const [isListOpen, setIsListOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const trimmed = name.trim();
  const { contacts, addContact, hasExactContact } = useContactSearch(name, {
    minLength: 1,
    pauseMs: 120,
  });
  const suggestions = useMemo(() => {
    const query = trimmed.toLowerCase();
    return uniqueNames([...knownPeople, ...contacts])
      .filter((candidate) => candidate.toLowerCase().includes(query))
      .slice(0, MAX_SUGGESTIONS);
  }, [contacts, knownPeople, trimmed]);
  const canCreateContact = hasAppleServices() && trimmed.length >= 2 && !hasExactContact;

  const change = (next: string, keepListOpen: boolean) => {
    onChange(next);
    setNotice(null);
    setIsListOpen(keepListOpen);
  };

  return (
    <div className="people-cluster-input-wrap">
      <input
        type="text"
        className="input-field people-cluster-name-input"
        placeholder={t.peopleClusterNamePlaceholder}
        value={name}
        autoFocus
        onFocus={() => setIsListOpen(true)}
        onBlur={() => window.setTimeout(() => setIsListOpen(false), 140)}
        onChange={(event) => change(event.target.value, true)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && trimmed) {
            event.preventDefault();
            onSubmit();
          } else if (event.key === "Escape") {
            onCancel();
          }
        }}
      />
      {isListOpen && (suggestions.length > 0 || canCreateContact) && (
        <div className="people-cluster-autocomplete" role="listbox">
          {suggestions.map((candidate) => (
            <button
              key={candidate}
              type="button"
              className="people-cluster-autocomplete-item"
              onMouseDown={(event) => {
                event.preventDefault();
                change(candidate, false);
              }}
            >
              <SfIcon name="person.crop.circle" size={14} />
              <span>{candidate}</span>
            </button>
          ))}
          {canCreateContact && (
            <button
              type="button"
              className="people-cluster-autocomplete-item create-contact-option"
              data-testid="cluster-create-contact-btn"
              onMouseDown={(event) => {
                event.preventDefault();
                setIsListOpen(false);
                setIsCreating(true);
              }}
            >
              <SfIcon name="person.crop.circle" size={14} />
              <span>+ {fill(t.createContactButtonLabel, { name: trimmed })}</span>
            </button>
          )}
        </div>
      )}
      {notice && (
        <div className="create-contact-inline-notice" role="status">
          ✓ {notice}
        </div>
      )}
      {isCreating && (
        <CreateContactModal
          initialName={trimmed}
          photoFilePath={face.filePath}
          photoMtimeMs={face.modifiedAtUnixMs}
          faceCrop={face.faceRegion}
          language={language}
          t={t}
          onCreated={({ displayName, alreadyExists }) => {
            setIsCreating(false);
            onChange(displayName);
            addContact(displayName);
            const text = alreadyExists ? t.createContactExistsNotice : t.createContactCreatedNotice;
            setNotice(fill(text, { name: displayName }));
          }}
          onClose={() => setIsCreating(false)}
        />
      )}
    </div>
  );
}
