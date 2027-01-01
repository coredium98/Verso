import { usePlaceSearch } from "../../hooks/usePlaceSearch";
import type { StoredPhotoDraft } from "../../hooks/useStoredPhotoDraft";
import type { TranslationCatalog } from "../../i18n/types";
import type { MediaMetadataDTO, UILanguage } from "../../types/domain";
import { formatExistingExifDate } from "../../utils/photoDate";
import { photoPeople, shortPhotoPlace } from "../../utils/photoFields";
import { formatPrimaryShortcut } from "../../utils/platform";
import { UnsavedNote } from "../studio/UnsavedNote";

const MOST_PLACES = 5;

interface LoupeInspectorProps {
  photo: MediaMetadataDTO;
  draft: StoredPhotoDraft;
  isSaving: boolean;
  isLast: boolean;
  language: UILanguage;
  t: TranslationCatalog;
  onSave: (thenNext: boolean) => void;
}

/** What the open photo says, and the form that changes it. */
export function LoupeInspector({
  photo,
  draft,
  isSaving,
  isLast,
  language,
  t,
  onSave,
}: LoupeInspectorProps) {
  const { fields, setField, typedDate, isDateUnreadable } = draft;
  const { suggestions } = usePlaceSearch(draft.placeQuery, language, MOST_PLACES);
  const canSave = draft.patch !== null && !isSaving;
  const rows = [
    {
      label: t.studioFieldDate,
      value: formatExistingExifDate(photo.captureDateRaw, language),
      missing: t.studioValueMissing,
    },
    {
      label: t.studioFieldPlace,
      value: shortPhotoPlace(photo),
      missing: t.studioValueMissing,
    },
    {
      label: t.studioFieldPeople,
      value: photoPeople(photo).join(", ") || null,
      missing: t.studioValueNone,
    },
  ];

  return (
    <aside className="loupe-inspector-drawer" data-testid="loupe-inspector-panel">
      <div className="loupe-inspector-section">
        <div className="loupe-inspector-heading">{t.studioCurrentHeading}</div>
        <div className="loupe-inspector-meta-list">
          {rows.map(({ label, value, missing }) => (
            <div key={label} className="studio-current-row">
              <span className="studio-current-label">{label}</span>
              <span className={`studio-current-val ${value ? "" : "is-missing"}`}>
                {value ?? missing}
              </span>
            </div>
          ))}
          {photo.relativeFolder && (
            <div className="studio-current-row">
              <span className="studio-current-label">{t.studioFolderLabel}</span>
              <span className="studio-current-val">{photo.relativeFolder}</span>
            </div>
          )}
        </div>
      </div>

      <div className="loupe-inspector-section">
        <label className="loupe-field">
          <span className="loupe-inspector-heading">{t.studioWhenHeading}</span>
          <input
            type="text"
            className="input-field"
            data-testid="loupe-date-input"
            placeholder={t.studioDateInputPlaceholder}
            value={fields.date}
            onChange={(event) => setField("date", event.target.value)}
          />
          {typedDate && <span className="form-row-hint">✓ {typedDate.displayLabel}</span>}
          {isDateUnreadable && (
            <span className="studio-date-invalid">{t.studioDateInvalidHint}</span>
          )}
        </label>

        <label className="loupe-field">
          <span className="loupe-inspector-heading">{t.studioWhereHeading}</span>
          <input
            type="text"
            className="input-field"
            data-testid="loupe-place-input"
            placeholder={t.studioPlacePlaceholder}
            value={fields.place}
            onChange={(event) => setField("place", event.target.value)}
          />
          {suggestions.length > 0 && (
            <div className="studio-place-dropdown">
              {suggestions.map((place) => (
                <button
                  key={place.id}
                  type="button"
                  className="studio-place-option"
                  onClick={() => draft.choosePlace(place)}
                >
                  <span>{place.label}</span>
                </button>
              ))}
            </div>
          )}
        </label>

        <label className="loupe-field">
          <span className="loupe-inspector-heading">{t.studioFieldPeople}</span>
          <input
            type="text"
            className="input-field"
            data-testid="loupe-people-input"
            placeholder={t.studioPeoplePlaceholder}
            value={fields.people}
            onChange={(event) => setField("people", event.target.value)}
          />
        </label>

        <label className="loupe-field">
          <span className="loupe-inspector-heading">{t.studioFieldStory}</span>
          <textarea
            rows={3}
            className="input-field"
            data-testid="loupe-story-input"
            placeholder={t.studioCaptionPlaceholder}
            value={fields.caption}
            onChange={(event) => setField("caption", event.target.value)}
          />
        </label>
      </div>

      {!draft.isEmpty && <UnsavedNote t={t} onDiscard={draft.clear} />}
      <div className="loupe-inspector-actions">
        <button
          type="button"
          className="btn btn-secondary studio-apply-pill-btn"
          data-testid="loupe-apply-btn"
          disabled={!canSave}
          onClick={() => onSave(false)}
        >
          {t.studioApplyButton}
        </button>
        <button
          type="button"
          className="btn btn-primary studio-apply-pill-btn"
          data-testid="loupe-apply-next-btn"
          disabled={!canSave && isLast}
          title={`${t.studioApplyAndNextButton} (${formatPrimaryShortcut("↵")})`}
          onClick={() => onSave(true)}
        >
          {t.studioApplyAndNextButton}
        </button>
      </div>
    </aside>
  );
}
