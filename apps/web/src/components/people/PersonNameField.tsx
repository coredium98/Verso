import { useMemo, useState } from "react";
import { useContactSearch } from "../../hooks/useContactSearch";
import type { TranslationCatalog } from "../../i18n/types";
import { uniqueNames } from "../../utils/photoFields";
import { SfIcon } from "../SfIcons";

const MAX_SUGGESTIONS = 8;

interface PersonNameFieldProps {
  name: string;
  knownPeople: string[];
  t: TranslationCatalog;
  onChange: (name: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

/** Asks who a face is, with the people of the folder and the imported contacts. */
export function PersonNameField({
  name,
  knownPeople,
  t,
  onChange,
  onSubmit,
  onCancel,
}: PersonNameFieldProps) {
  const [isListOpen, setIsListOpen] = useState(false);
  const trimmed = name.trim();
  const contacts = useContactSearch(name, { minLength: 1, pauseMs: 120 });
  const suggestions = useMemo(() => {
    const query = trimmed.toLowerCase();
    return uniqueNames([...knownPeople, ...contacts])
      .filter((candidate) => candidate.toLowerCase().includes(query))
      .slice(0, MAX_SUGGESTIONS);
  }, [contacts, knownPeople, trimmed]);

  const change = (next: string, keepListOpen: boolean) => {
    onChange(next);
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
      {isListOpen && suggestions.length > 0 && (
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
        </div>
      )}
    </div>
  );
}
