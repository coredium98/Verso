import { useState } from "react";
import { replaceLastName, usePeopleSuggestions } from "../../hooks/usePeopleSuggestions";

interface NameInputProps {
  id: string;
  value: string;
  knownPeople: string[];
  placeholder?: string;
  onChange: (value: string) => void;
}

/** One name, or several with commas, completed with the people that Verso knows. */
export function NameInput({ id, value, knownPeople, placeholder, onChange }: NameInputProps) {
  const [isTyping, setIsTyping] = useState(false);
  const { suggestions } = usePeopleSuggestions(isTyping ? value : "", knownPeople);
  return (
    <div className="studio-place-search">
      <input
        id={id}
        type="text"
        className="input-field"
        placeholder={placeholder}
        value={value}
        onBlur={() => setIsTyping(false)}
        onChange={(event) => {
          onChange(event.target.value);
          setIsTyping(true);
        }}
      />
      {suggestions.length > 0 && (
        <div className="studio-place-dropdown">
          {suggestions.map(({ name }) => (
            <button
              key={name}
              type="button"
              tabIndex={-1}
              className="studio-place-option"
              // Before the field loses the focus, which closes the list.
              onMouseDown={(event) => {
                event.preventDefault();
                onChange(replaceLastName(value, name));
                setIsTyping(false);
              }}
            >
              <span className="studio-place-option-label">{name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
