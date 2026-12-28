import { useEffect, useMemo, useRef, useState } from "react";
import type { TranslationCatalog } from "../i18n/types";
import type { MediaMetadataDTO, UILanguage } from "../types/domain";
import {
  buildSmartSuggestions,
  type SearchSuggestion,
  type SearchToken,
  type SearchTokenKind,
} from "../utils/mediaSearch";
import { formatPrimaryShortcut, splitPathSegments } from "../utils/platform";
import { SfIcon, type SfIconName } from "./SfIcons";
import { useScopedState } from "../hooks/useScopedState";

export type SearchScope = "current" | "parent";

interface SmartSearchBarProps {
  query: string;
  tokens: SearchToken[];
  scope: SearchScope;
  parentFolderName: string;
  currentSubfolderPath: string | null;
  items: MediaMetadataDTO[];
  resultCount: number;
  language: UILanguage;
  t: TranslationCatalog;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onQueryChange: (next: string) => void;
  onTokensChange: (next: SearchToken[]) => void;
  onScopeChange: (next: SearchScope) => void;
}

function iconForKind(kind: SearchTokenKind): SfIconName {
  switch (kind) {
    case "person":
      return "person.crop.circle";
    case "place":
      return "mappin.and.ellipse";
    case "year":
    case "month":
      return "calendar";
  }
}

function labelForKind(kind: SearchTokenKind, t: TranslationCatalog): string {
  switch (kind) {
    case "person":
      return t.searchKindPerson;
    case "place":
      return t.searchKindPlace;
    case "year":
      return t.searchKindYear;
    case "month":
      return t.searchKindMonth;
  }
}

export function SmartSearchBar({
  query,
  tokens,
  scope,
  parentFolderName,
  currentSubfolderPath,
  items,
  resultCount,
  language,
  t,
  inputRef,
  onQueryChange,
  onTokensChange,
  onScopeChange,
}: SmartSearchBarProps) {
  const [focused, setFocused] = useState(false);
  const [highlightIdx, setHighlightIdx] = useScopedState(`${tokens.length}::${query}`, 0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const localInputRef = useRef<HTMLInputElement | null>(null);
  const activeInputRef = inputRef ?? localInputRef;

  const suggestions = useMemo(
    () => buildSmartSuggestions(items, query, tokens, language, 8),
    [items, query, tokens, language],
  );

  useEffect(() => {
    if (!focused) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setFocused(false);
      }
    };
    window.addEventListener("mousedown", handleOutside);
    return () => window.removeEventListener("mousedown", handleOutside);
  }, [focused]);

  const addSuggestion = (suggestion: SearchSuggestion) => {
    const id = `${suggestion.kind}:${suggestion.value.toLowerCase()}`;
    if (!tokens.some((tok) => tok.id === id)) {
      onTokensChange([
        ...tokens,
        {
          id,
          kind: suggestion.kind,
          value: suggestion.value,
          label: suggestion.label,
        },
      ]);
    }
    onQueryChange("");
    activeInputRef.current?.focus();
  };

  const removeToken = (id: string) => {
    onTokensChange(tokens.filter((tok) => tok.id !== id));
    activeInputRef.current?.focus();
  };

  const clearAll = () => {
    onQueryChange("");
    onTokensChange([]);
    activeInputRef.current?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace" && query.length === 0 && tokens.length > 0) {
      event.preventDefault();
      onTokensChange(tokens.slice(0, -1));
      return;
    }
    if (event.key === "Escape") {
      setFocused(false);
      activeInputRef.current?.blur();
      return;
    }
    if (!focused || suggestions.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightIdx((prev) => (prev + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightIdx((prev) => (prev - 1 + suggestions.length) % suggestions.length);
    } else if (event.key === "Enter" && query.trim().length > 0 && suggestions[highlightIdx]) {
      event.preventDefault();
      addSuggestion(suggestions[highlightIdx]);
    }
  };

  const hasActiveSearch = query.trim().length > 0 || tokens.length > 0;
  const currentFolderShortName = currentSubfolderPath
    ? (splitPathSegments(currentSubfolderPath).pop() ?? currentSubfolderPath)
    : null;
  const showScopeBar = Boolean(currentFolderShortName) || hasActiveSearch;

  return (
    <div className="smart-search-wrap" ref={containerRef}>
      <div
        className={`smart-search-pill ${focused ? "is-focused" : ""}`}
        onClick={() => activeInputRef.current?.focus()}
      >
        <span className="smart-search-icon">
          <SfIcon name="magnifyingglass" size={14} />
        </span>

        <div className="smart-search-tokens">
          {tokens.map((tok) => (
            <span key={tok.id} className={`smart-token is-${tok.kind}`}>
              <SfIcon name={iconForKind(tok.kind)} size={12} />
              <span className="smart-token-kind">{labelForKind(tok.kind, t)}:</span>
              <span className="smart-token-label">{tok.label}</span>
              <button
                type="button"
                className="smart-token-remove"
                aria-label={`${t.removeFilterLabel} ${tok.label}`}
                onClick={(e) => {
                  e.stopPropagation();
                  removeToken(tok.id);
                }}
              >
                <SfIcon name="xmark" size={10} />
              </button>
            </span>
          ))}

          <input
            ref={activeInputRef}
            type="text"
            className="smart-search-input"
            value={query}
            placeholder={tokens.length === 0 ? t.smartSearchPlaceholder : t.smartSearchAddMore}
            onFocus={() => setFocused(true)}
            onChange={(e) => {
              onQueryChange(e.target.value);
              setFocused(true);
            }}
            onKeyDown={handleKeyDown}
          />
        </div>

        {hasActiveSearch ? (
          <button
            type="button"
            className="smart-search-clear"
            title={t.clearSearchAction}
            aria-label={t.clearSearchAction}
            onClick={(e) => {
              e.stopPropagation();
              clearAll();
            }}
          >
            <SfIcon name="xmark" size={12} />
          </button>
        ) : (
          <kbd className="smart-search-kbd">{formatPrimaryShortcut("F")}</kbd>
        )}

        {focused && suggestions.length > 0 && (
          <div
            className="smart-search-popover"
            role="listbox"
            aria-label={t.smartSearchSuggestions}
          >
            <div className="smart-search-popover-header">{t.smartSearchSuggestions}</div>
            {suggestions.map((sug, idx) => (
              <button
                key={`${sug.kind}:${sug.value}`}
                type="button"
                role="option"
                aria-selected={idx === highlightIdx}
                className={`smart-search-option ${idx === highlightIdx ? "is-highlighted" : ""}`}
                onMouseEnter={() => setHighlightIdx(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  addSuggestion(sug);
                }}
              >
                <span className="smart-search-option-left">
                  <span className={`smart-search-option-icon is-${sug.kind}`}>
                    <SfIcon name={iconForKind(sug.kind)} size={14} />
                  </span>
                  <span className="smart-search-option-label">{sug.label}</span>
                  <span className="smart-search-option-kind">{labelForKind(sug.kind, t)}</span>
                </span>
                <span className="smart-search-option-count">{sug.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {showScopeBar && (
        <div className="finder-scope-bar" role="group" aria-label={t.searchScopeLabel}>
          <div className="finder-scope-left">
            <span className="finder-scope-label">{t.searchScopeLabel}</span>
            <div className="finder-scope-pills">
              {currentFolderShortName && (
                <button
                  type="button"
                  className={`finder-scope-btn ${scope === "current" ? "is-active" : ""}`}
                  onClick={() => onScopeChange("current")}
                >
                  <SfIcon name="folder" size={12} />
                  <span>« {currentFolderShortName} »</span>
                </button>
              )}
              <button
                type="button"
                className={`finder-scope-btn ${
                  !currentFolderShortName || scope === "parent" ? "is-active" : ""
                }`}
                onClick={() => onScopeChange("parent")}
              >
                <SfIcon name="folder" size={12} />
                <span>{parentFolderName}</span>
              </button>
            </div>
          </div>

          {hasActiveSearch && (
            <span className="finder-scope-count">
              {resultCount} {resultCount === 1 ? t.searchResultSingular : t.searchResultPlural}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
