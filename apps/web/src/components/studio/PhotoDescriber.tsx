import { useEffect, useRef, useState } from "react";
import { versoBridge } from "../../bridge/client";
import { useDescriber } from "../../hooks/useDescriber";
import { useLatest } from "../../hooks/useLatest";
import type { PhotoDraft } from "../../hooks/usePhotoDraft";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { MediaMetadataDTO, PhotoDescriptionDTO, UILanguage } from "../../types/domain";
import { formatBytes } from "../../utils/format";
import { draftPlaceLabel, splitNames } from "../../utils/photoDraft";
import { ConfirmDialog } from "../ConfirmDialog";
import { DescriberDownload } from "../DescriberSettings";
import { SfIcon } from "../SfIcons";
import { SuggestionRow } from "./SuggestionRow";

interface PhotoDescriberProps {
  photo: MediaMetadataDTO;
  draft: PhotoDraft;
  language: UILanguage;
  t: TranslationCatalog;
  onError: (error: unknown) => void;
}

/**
 * Proposes a sentence about the photo, and the person decides what becomes of it. Give it a `key` for
 * each photo: leaving the photo stops the model.
 */
export function PhotoDescriber({ photo, draft, language, t, onError }: PhotoDescriberProps) {
  const describer = useDescriber();
  const [isAsking, setIsAsking] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const [found, setFound] = useState<PhotoDescriptionDTO | null>(null);
  /** The question that is still wanted. Stopping, or leaving the photo, wants none. */
  const wanted = useRef<symbol | null>(null);
  /** The person asked for a description, and the model is on its way. */
  const isPromised = useRef(false);

  const stop = () => {
    if (!wanted.current) return;
    wanted.current = null;
    setIsWorking(false);
    void versoBridge.invoke("stopDescribing").catch(() => undefined);
  };
  const latestStop = useRef(stop);
  useEffect(() => {
    latestStop.current = stop;
  });
  useEffect(() => () => latestStop.current(), []);

  const describe = async () => {
    const question = Symbol("description");
    wanted.current = question;
    setFound(null);
    setIsWorking(true);
    try {
      const answer = await versoBridge.invoke("describePhoto", {
        filePath: photo.filePath,
        people: splitNames(draft.people),
        place: draftPlaceLabel(draft.place),
        caption: draft.caption,
      });
      if (wanted.current === question) setFound(answer);
    } catch (error) {
      if (wanted.current === question) onError(error);
    } finally {
      if (wanted.current === question) {
        wanted.current = null;
        setIsWorking(false);
      }
    }
  };

  // The proposal is taller than the button, which can be at the bottom of the panel.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (found) box.current?.scrollIntoView?.({ block: "nearest" });
  }, [found]);

  const { status } = describer;
  const isReady = status?.isInstalled === true && !status.isDownloading;
  const latestDescribe = useLatest(describe);
  useEffect(() => {
    if (!isReady || !isPromised.current) return;
    isPromised.current = false;
    void latestDescribe.current();
  }, [isReady, latestDescribe]);

  if (!status?.isAvailable) return null;
  if (status.isDownloading) {
    return <DescriberDownload describer={describer} status={status} t={t} language={language} />;
  }

  const write = (caption: string) => {
    draft.setCaption(caption);
    setFound(null);
  };
  const caption = found?.caption;
  const completed = found?.completedCaption;
  const hasCaption = Boolean(draft.caption.trim() || photo.caption?.trim());
  const note = found && !caption ? t.describerNothing : describer.problem;
  return (
    <div className="studio-voice-box" ref={box}>
      {caption ? (
        <SuggestionRow
          t={t}
          label={t.describerProposal}
          acceptLabel={
            !hasCaption
              ? t.suggestionInsertAction
              : completed
                ? t.describerAddAfter
                : t.describerReplace
          }
          onAccept={() => write(completed ?? caption)}
          other={
            hasCaption && completed
              ? { label: t.describerReplace, onAccept: () => write(caption) }
              : undefined
          }
          onDismiss={() => setFound(null)}
        >
          <strong>« {caption} »</strong>
        </SuggestionRow>
      ) : (
        <button
          type="button"
          className="studio-voice-btn"
          onClick={() => {
            if (isWorking) stop();
            else if (status.isInstalled) void describe();
            else setIsAsking(true);
          }}
        >
          <SfIcon name={isWorking ? "stop.fill" : "sparkles"} size={13} />
          <span>{isWorking ? t.describerStop : t.describerButton}</span>
        </button>
      )}
      {(isWorking || note) && (
        <p className="studio-voice-text" role="status">
          {isWorking ? t.describerWorking : note}
        </p>
      )}
      {isAsking && (
        <ConfirmDialog
          title={t.describerQuestion}
          body={fill(t.describerQuestionNote, { size: formatBytes(status.sizeBytes, language) })}
          cancelLabel={t.cancelAction}
          confirmLabel={t.describerDownload}
          isSafe
          onCancel={() => setIsAsking(false)}
          onConfirm={() => {
            setIsAsking(false);
            isPromised.current = true;
            void describer.download();
          }}
        />
      )}
    </div>
  );
}
