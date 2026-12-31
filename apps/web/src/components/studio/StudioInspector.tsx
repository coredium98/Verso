import { useMemo } from "react";
import type { PhotoDateEstimate } from "../../hooks/useDateEstimate";
import type { PhotoDraft } from "../../hooks/usePhotoDraft";
import type { PhotoSelection } from "../../hooks/usePhotoSelection";
import type { PhotoSuggestions } from "../../hooks/usePhotoSuggestions";
import type { ScanSuggestionKind } from "../../hooks/useScanInsights";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { EventPlaceDTO, Lives, MediaMetadataDTO, UILanguage } from "../../types/domain";
import type { TypedDraft } from "../../utils/draftStorage";
import { dateProblem } from "../../utils/photoDates";
import { formatPrimaryShortcut } from "../../utils/platform";
import { commonRating } from "../../utils/rating";
import { parseSpokenPhotoStory } from "../../utils/storyVoiceParser";
import { buildThumbUrl } from "../../utils/thumbUrl";
import { SfIcon } from "../SfIcons";
import { StarRating } from "../StarRating";
import { CurrentDetailsCard } from "./CurrentDetailsCard";
import { describeSelection } from "./currentDetails";
import { DateCard } from "./DateCard";
import { PeopleStoryCard } from "./PeopleStoryCard";
import { PhotoTools } from "./PhotoTools";
import { PlaceCard } from "./PlaceCard";
import { SuggestionRow } from "./SuggestionRow";
import { UnsavedNote } from "./UnsavedNote";
import { VoiceStory } from "./VoiceStory";

interface StudioInspectorProps {
  selection: PhotoSelection;
  draft: PhotoDraft;
  /** A text that waits for a group of photos with this one. */
  groupDraft: TypedDraft | null;
  onOpenGroupDraft: (draft: TypedDraft) => void;
  suggestions: PhotoSuggestions;
  dateEstimate: PhotoDateEstimate;
  eventPlace: EventPlaceDTO | null | undefined;
  lives: Lives;
  knownPeople: string[];
  isSaving: boolean;
  isSplitting: boolean;
  /** Changes with the files of the folder. */
  filesVersion: unknown;
  language: UILanguage;
  t: TranslationCatalog;
  onOpen: (filePath: string) => void;
  /** Shows a photo that can be in another folder. */
  onOpenProof: (filePath: string) => void;
  onTagFaces: (photo: MediaMetadataDTO) => void;
  onCrop: (photo: MediaMetadataDTO) => void;
  onRestore: (photo: MediaMetadataDTO) => void;
  onSplit: (filePath: string) => void;
  onRotate: (degreesClockwise: number) => void;
  onRate: (rating: number) => void;
  onApply: (thenNext: boolean) => void;
  onRemoveVoice: (filePath: string, voicePath: string) => void;
  onDismissScan: (filePath: string, kind: ScanSuggestionKind) => void;
  onDismiss: (keys: string[]) => void;
  onStatusNotice: (message: string) => void;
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
  lives,
  knownPeople,
  isSaving,
  isSplitting,
  filesVersion,
  language,
  t,
  onOpen,
  onOpenProof,
  onTagFaces,
  onCrop,
  onRestore,
  onSplit,
  onRotate,
  onRate,
  onApply,
  onRemoveVoice,
  onDismissScan,
  onDismiss,
  onStatusNotice,
  onError,
}: StudioInspectorProps) {
  const { selectedItems, single } = selection;
  const count = selectedItems.length;
  const details = useMemo(
    () => describeSelection(selectedItems, language, t),
    [language, selectedItems, t],
  );
  const { rotation } = suggestions;

  if (count === 0) {
    return (
      <div className="studio-editor-empty">
        <p className="empty-body">{t.studioNoSelection}</p>
      </div>
    );
  }

  /** Fills the story, and the fields that are still empty. */
  const fillFromSpeech = (transcript: string) => {
    const story = parseSpokenPhotoStory(transcript, knownPeople, language);
    if (!story.storyText) return;
    draft.setCaption(story.storyText);
    if (!draft.date.trim() && story.dateText) draft.setDate(story.dateText);
    const query = story.place?.label ?? story.placeText;
    if (!draft.place.chosen && !draft.place.query.trim() && query) {
      draft.setPlace({ query, chosen: story.place });
    }
    if (!draft.people.trim() && story.people.length > 0) draft.setPeople(story.people.join(", "));
    onStatusNotice(t.voiceDictateAppliedNotice);
  };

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
          <PhotoTools
            photo={single?.mediaKind === "photo" ? single : null}
            isSaving={isSaving}
            isSplitting={isSplitting}
            t={t}
            onTagFaces={onTagFaces}
            onRotate={onRotate}
            onCrop={onCrop}
            onRestore={onRestore}
            onSplit={onSplit}
          />
          <VoiceStory
            // Another photo stops the recording, which stays with the photo it is about.
            key={single?.filePath ?? "several photos"}
            filePath={single?.mediaKind === "photo" ? single.filePath : null}
            version={filesVersion}
            language={language}
            t={t}
            onStory={fillFromSpeech}
            onStatusNotice={onStatusNotice}
            onRemove={onRemoveVoice}
            onError={onError}
          />
        </>
      )}

      {groupDraft && draft.isEmpty && (
        <div className="unsaved-note" data-testid="group-draft-note">
          <span>{fill(t.unsavedGroupTextLabel, { count: groupDraft.paths.length })}</span>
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
          onDismiss={() => onDismissScan(rotation.filePath, "rotation")}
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
        problem={single && dateProblem(single, lives)}
        isMissing={details.date.status === "missing"}
        language={language}
        t={t}
        onDismissScan={onDismissScan}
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
        single={single}
        knownPeople={knownPeople}
        t={t}
        onDismissScan={onDismissScan}
        onDismiss={onDismiss}
        onStatusNotice={onStatusNotice}
      />

      {count > 1 && <span className="form-row-hint">{t.studioBatchLeaveBlankHint}</span>}

      {!draft.isEmpty && <UnsavedNote t={t} onDiscard={draft.clear} />}
      <div className="studio-apply-footer">
        <button
          type="button"
          className="btn btn-secondary studio-apply-pill-btn"
          disabled={!canApply}
          onClick={() => onApply(false)}
        >
          {t.studioApplyButton} ({count})
        </button>
        <button
          type="button"
          className="btn btn-primary studio-apply-pill-btn"
          data-testid="studio-apply-next-btn"
          disabled={!canApply}
          title={`${t.studioApplyAndNextButton} (${formatPrimaryShortcut("↵")})`}
          onClick={() => onApply(true)}
        >
          {t.studioApplyAndNextButton}
        </button>
      </div>
    </div>
  );
}
