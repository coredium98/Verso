import { useMemo, useState } from "react";
import type { PhotoDateEstimate } from "../../hooks/useDateEstimate";
import type { PhotoDraft } from "../../hooks/usePhotoDraft";
import type { PhotoSelection } from "../../hooks/usePhotoSelection";
import { usePhotoVoice } from "../../hooks/usePhotoVoice";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type {
  EventPlaceDTO,
  FaceRegionDTO,
  MediaMetadataDTO,
  PhotoSuggestionsDTO,
  TypedDraftDTO,
  UILanguage,
} from "../../types/domain";
import { commonRating, type StarsChange } from "../../utils/rating";
import { isLocalPhoto } from "../../utils/photoFields";
import { photoTools } from "../../utils/photoTools";
import { buildThumbUrl } from "../../utils/thumbUrl";
import { SfIcon } from "../SfIcons";
import { StarRating } from "../StarRating";
import { ActionBar } from "../ActionBar";
import { CurrentDetailsCard } from "./CurrentDetailsCard";
import { describeSelection } from "./currentDetails";
import { DateCard } from "./DateCard";
import { PeopleStoryCard } from "./PeopleStoryCard";
import { PhotoDescriber } from "./PhotoDescriber";
import { PlaceCard } from "./PlaceCard";
import { SuggestionRow } from "./SuggestionRow";
import { UnsavedNote } from "./UnsavedNote";
import { PhotoVoice } from "./PhotoVoice";
import { StoryTeller } from "./StoryTeller";

interface StudioInspectorProps {
  selection: PhotoSelection;
  draft: PhotoDraft;
  /** A text that waits for a group of photos with this one. */
  groupDraft: TypedDraftDTO | null;
  onOpenGroupDraft: (draft: TypedDraftDTO) => void;
  suggestions: PhotoSuggestionsDTO;
  dateEstimate: PhotoDateEstimate;
  eventPlace: EventPlaceDTO | null | undefined;
  knownPeople: string[];
  knownPlaces: string[];
  isSaving: boolean;
  /** Changes with the files of the folder. */
  filesVersion: unknown;
  language: UILanguage;
  t: TranslationCatalog;
  onOpen: (filePath: string) => void;
  /** Shows a photo that can be in another folder. */
  onOpenProof: (filePath: string) => void;
  onTagFaces: (photo: MediaMetadataDTO, face?: FaceRegionDTO) => void;
  onCrop: (photo: MediaMetadataDTO) => void;
  onRestore: (photo: MediaMetadataDTO) => void;
  onRotate: (degreesClockwise: number) => void;
  onRate: (change: StarsChange) => void;
  /** One photo is saved by itself. Several wait for the button. */
  onApply: () => void;
  /** Absent without another photo. */
  onNext?: () => void;
  /** What is typed for this photo could not be saved. */
  isRefused: boolean;
  onHold: (isHeld: boolean) => void;
  onRemoveVoice: (filePath: string, voicePath: string) => void;
  /** The voice could not stay beside its photo. */
  onVoiceLost: () => void;
  onNotice: (message: string) => void;
  onDismiss: (keys: string[]) => void;
  onError: (error: unknown) => void;
}

/** The details of the selected photos, and the form that changes them. */
export function StudioInspector({
  selection,
  draft,
  groupDraft,
  onOpenGroupDraft,
  suggestions,
  dateEstimate,
  eventPlace,
  knownPeople,
  knownPlaces,
  isSaving,
  filesVersion,
  language,
  t,
  onOpen,
  onOpenProof,
  onTagFaces,
  onCrop,
  onRestore,
  onRotate,
  onRate,
  onApply,
  onNext,
  isRefused,
  onHold,
  onRemoveVoice,
  onVoiceLost,
  onNotice,
  onDismiss,
  onError,
}: StudioInspectorProps) {
  const { selectedItems, single } = selection;
  const count = selectedItems.length;
  const details = useMemo(
    () => describeSelection(selectedItems, language, t),
    [language, selectedItems, t],
  );
  const { rotation } = suggestions;
  const [recordings, setRecordings] = useState(0);
  const picture = single?.mediaKind === "photo" ? single : null;
  const recordedPath = picture?.filePath ?? null;
  const voicePath = usePhotoVoice(recordedPath, filesVersion, recordings);

  if (count === 0) {
    return (
      <div className="studio-editor-empty">
        <p className="empty-body">{t.studioNoSelection}</p>
      </div>
    );
  }

  const canApply = draft.patch !== null && !isSaving;
  return (
    <div className="studio-editor-form">
      <div className="studio-selection-banner">
        <strong className="studio-selection-title">
          {single ? single.filename : fill(t.photosSelectedLabel, { count })}
        </strong>
        <button type="button" className="studio-deselect-btn" onClick={selection.clear}>
          {t.studioDeselectAll}
        </button>
      </div>

      {single && (
        <button
          type="button"
          className="studio-inspector-preview"
          data-testid="studio-inspector-preview-btn"
          title={t.loupeOpenButton}
          onClick={() => onOpen(single.filePath)}
        >
          <img
            src={buildThumbUrl(single.filePath, 420, { mtime: single.modifiedAtUnixMs })}
            alt={single.filename}
            className="studio-inspector-preview-img"
          />
          <span className="studio-inspector-preview-pill">
            <SfIcon name="magnifyingglass" size={12} />
            <span>{t.loupeOpenButton}</span>
          </span>
        </button>
      )}

      <CurrentDetailsCard details={details} single={single} language={language} t={t} />

      {selectedItems.some((item) => item.mediaKind === "photo") && (
        <>
          <StarRating
            rating={commonRating(selectedItems)}
            disabled={isSaving}
            t={t}
            onRate={onRate}
          />
          <ActionBar
            t={t}
            isLeading
            actions={photoTools(t, {
              isDisabled: isSaving,
              onRotate,
              onCrop: picture ? () => onCrop(picture) : undefined,
              onTagFaces: picture ? () => onTagFaces(picture) : undefined,
              onRestore: picture ? () => onRestore(picture) : undefined,
            })}
          />
          <StoryTeller
            key={selectedItems.map((item) => item.filePath).join("\n")}
            draft={draft}
            details={details}
            filePath={recordedPath}
            hasVoice={voicePath !== null}
            knownPeople={knownPeople}
            knownPlaces={knownPlaces}
            t={t}
            onRecorded={(isVoiceKept) => {
              if (isVoiceKept) setRecordings((count) => count + 1);
              else onVoiceLost();
            }}
            onHold={onHold}
            onNotice={onNotice}
            onError={onError}
          />
          <PhotoVoice
            key={`${voicePath}-${recordings}`}
            filePath={recordedPath}
            voicePath={voicePath}
            t={t}
            onRemove={onRemoveVoice}
            onError={onError}
          />
        </>
      )}

      {groupDraft && draft.isEmpty && (
        <div className="unsaved-note" data-testid="group-draft-note">
          <span>{fill(t.unsavedGroupTextLabel, { count: groupDraft.filePaths.length })}</span>
          <button
            type="button"
            className="btn btn-secondary studio-compact-btn"
            onClick={() => onOpenGroupDraft(groupDraft)}
          >
            {t.unsavedGroupChooseAction}
          </button>
        </div>
      )}

      {rotation && (
        <SuggestionRow
          t={t}
          label={t.suggestionRotationLabel}
          acceptLabel={t.suggestionRotateAction}
          isPrimary
          disabled={isSaving}
          onAccept={() => onRotate(rotation.degrees)}
          onDismiss={() => onDismiss([rotation.dismissKey])}
        >
          <strong>{rotation.degrees}°</strong>
        </SuggestionRow>
      )}

      {draft.reuseLastSaved && (
        <button
          type="button"
          className="btn btn-secondary studio-reuse-prev-btn"
          data-testid="studio-reuse-prev-btn"
          onClick={draft.reuseLastSaved}
        >
          <SfIcon name="doc.on.doc" size={13} />
          <span>{t.studioReusePrevDatePlaceButton}</span>
        </button>
      )}

      <DateCard
        draft={draft}
        suggestions={suggestions}
        dateEstimate={dateEstimate}
        isMissing={details.date.status === "missing"}
        language={language}
        t={t}
        onDismiss={onDismiss}
        onOpen={onOpenProof}
        onError={onError}
      />
      <PlaceCard
        draft={draft}
        suggestions={suggestions}
        eventPlace={eventPlace}
        isMissing={details.place.status === "missing"}
        language={language}
        t={t}
      />
      <PeopleStoryCard
        draft={draft}
        suggestions={suggestions}
        isCaptionMissing={details.story.status === "missing"}
        knownPeople={knownPeople}
        t={t}
        onDismiss={onDismiss}
        picture={picture ?? undefined}
        onTagFaces={onTagFaces}
      >
        {single && isLocalPhoto(single) && (
          <PhotoDescriber
            key={single.filePath}
            photo={single}
            draft={draft}
            language={language}
            t={t}
            onError={onError}
          />
        )}
      </PeopleStoryCard>

      {count > 1 && <span className="form-row-hint">{t.studioBatchLeaveBlankHint}</span>}

      {!draft.isEmpty && (count > 1 || isRefused || draft.isDateUnreadable) && (
        <UnsavedNote t={t} onDiscard={draft.clear} />
      )}
      <div className="studio-apply-footer">
        {single ? (
          <button
            type="button"
            className="btn btn-secondary studio-apply-pill-btn"
            data-testid="studio-next-btn"
            disabled={!onNext}
            title={`${t.nextPhotoAction} (Ctrl+↵)`}
            onClick={onNext}
          >
            {t.nextPhotoAction}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary studio-apply-pill-btn"
            data-testid="studio-apply-btn"
            disabled={!canApply}
            title={`${applyLabel(draft, count, t)} (Ctrl+↵)`}
            onClick={onApply}
          >
            {applyLabel(draft, count, t)}
          </button>
        )}
      </div>
    </div>
  );
}

/** Says what the button writes, and in how many photos: a mistake there is wide. */
function applyLabel({ filled }: PhotoDraft, count: number, t: TranslationCatalog): string {
  const labels = {
    date: t.applyDate,
    place: t.applyPlace,
    people: t.applyPeople,
    caption: t.applyCaption,
  };
  return fill(filled.length === 1 ? labels[filled[0]] : t.applyDetails, { count });
}
