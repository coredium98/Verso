import { useDictation } from "../../hooks/useDictation";
import type { TranslationCatalog } from "../../i18n/types";
import type { MediaMetadataDTO, UILanguage } from "../../types/domain";
import { hasAppleServices } from "../../utils/platform";
import { SfIcon } from "../SfIcons";

interface PhotoToolsProps {
  /** The photo, when only one is selected. */
  photo: MediaMetadataDTO | null;
  isSaving: boolean;
  isSplitting: boolean;
  t: TranslationCatalog;
  onTagFaces: (photo: MediaMetadataDTO) => void;
  onOpen: (filePath: string) => void;
  onRotate: (degreesClockwise: number) => void;
  onRestore: (photo: MediaMetadataDTO) => void;
  onSplit: (filePath: string) => void;
}

/** What can be done with the picture itself. */
export function PhotoTools({
  photo,
  isSaving,
  isSplitting,
  t,
  onTagFaces,
  onOpen,
  onRotate,
  onRestore,
  onSplit,
}: PhotoToolsProps) {
  const faceCount = photo?.faceRegions?.length ?? 0;
  return (
    <>
      <div className="studio-quick-tools-row">
        {photo && (
          <>
            <button
              type="button"
              className="studio-faces-pill-btn"
              style={{ flex: 1 }}
              onClick={() => onTagFaces(photo)}
            >
              <SfIcon name="person.crop.circle" size={16} />
              <span>{t.studioTagFacesButton}</span>
              {faceCount > 0 && <span className="studio-faces-badge">{faceCount}</span>}
            </button>
            <button
              type="button"
              className="btn btn-secondary studio-compact-btn"
              onClick={() => onOpen(photo.filePath)}
            >
              {t.loupeOpenButton}
            </button>
          </>
        )}
        <button
          type="button"
          className="btn btn-secondary studio-compact-btn"
          title={t.rotateLeftTooltip}
          disabled={isSaving}
          onClick={() => onRotate(270)}
        >
          ↺ 90°
        </button>
        <button
          type="button"
          className="btn btn-secondary studio-compact-btn"
          title={t.rotateRightTooltip}
          disabled={isSaving}
          onClick={() => onRotate(90)}
        >
          ↻ 90°
        </button>
      </div>

      {photo && (
        <div className="studio-quick-tools-row">
          <button
            type="button"
            className="btn btn-secondary studio-compact-btn"
            style={{ flex: 1 }}
            onClick={() => onRestore(photo)}
          >
            <SfIcon name="sparkles" size={13} />
            <span>{t.scanRestoreColorButton}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary studio-compact-btn"
            style={{ flex: 1 }}
            disabled={isSplitting}
            onClick={() => onSplit(photo.filePath)}
          >
            <span>{isSplitting ? "…" : t.scanSplitFlatbedButton}</span>
          </button>
        </div>
      )}
    </>
  );
}

interface DictationButtonProps {
  language: UILanguage;
  t: TranslationCatalog;
  onDone: (transcript: string) => void;
  onError: (error: unknown) => void;
}

/** Tells the story of the photo aloud. Only the Mac can listen. */
export function DictationButton({ language, t, onDone, onError }: DictationButtonProps) {
  const { isListening, transcript, toggle } = useDictation({
    language,
    unavailableMessage: t.voiceDictateUnavailable,
    onDone,
    onError,
  });
  if (!hasAppleServices()) return null;
  return (
    <div className="studio-voice-box">
      <button
        type="button"
        className={`studio-voice-btn ${isListening ? "is-recording" : ""}`}
        onClick={toggle}
      >
        <SfIcon name="mic" size={15} />
        <span>{isListening ? t.voiceDictateStopButton : t.voiceDictateButton}</span>
      </button>
      {isListening && (
        <span className="studio-voice-live">{transcript || t.voiceDictateListeningHint}</span>
      )}
    </div>
  );
}
