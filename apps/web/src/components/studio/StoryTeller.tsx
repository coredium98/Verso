import { useEffect, useRef, useState } from "react";
import { versoBridge } from "../../bridge/client";
import type { PhotoDraft } from "../../hooks/usePhotoDraft";
import { useLatest } from "../../hooks/useLatest";
import { useToldStory } from "../../hooks/useToldStory";
import { draftPlaceLabel } from "../../utils/photoDraft";
import type { TranslationCatalog } from "../../i18n/types";
import { SfIcon } from "../SfIcons";
import type { CurrentDetails } from "./currentDetails";
import { SuggestionRow } from "./SuggestionRow";

interface StoryTellerProps {
  draft: PhotoDraft;
  details: CurrentDetails;
  /** The voice stays beside this photo. Several photos only get the text. */
  filePath: string | null;
  hasVoice: boolean;
  knownPeople: string[];
  /** Places that the person can name. They help to spell them. */
  knownPlaces: string[];
  t: TranslationCatalog;
  /** The files beside the photo changed, or could not be written. */
  onRecorded: (isVoiceKept: boolean) => void;
  /** The details of the photo wait for the end of the story, and for the answers about it. */
  onHold: (isHeld: boolean) => void;
  onNotice: (message: string) => void;
  onError: (error: unknown) => void;
}

type Step = "idle" | "starting" | "listening" | "writing";

/**
 * Tells the story of the chosen photos aloud. Give it a `key` for each choice: leaving the photo
 * stops the recording, which stays with the photo that it is about.
 */
export function StoryTeller({
  draft,
  details,
  filePath,
  hasVoice,
  knownPeople,
  knownPlaces,
  t,
  onRecorded,
  onHold,
  onNotice,
  onError,
}: StoryTellerProps) {
  const [step, setStep] = useState<Step>("idle");
  const [keepsVoice, setKeepsVoice] = useState(false);
  const [transcript, setTranscript] = useState("");
  const told = useToldStory(draft, details, knownPeople);
  const { choices, settle, isAsking } = told;
  const isHeld = step !== "idle" || isAsking;
  const latestHold = useLatest(onHold);
  useEffect(() => latestHold.current(isHeld), [isHeld, latestHold]);
  useEffect(() => () => latestHold.current(false), [latestHold]);
  const isOpen = useRef(false);
  const isListening = useRef(false);

  const start = async () => {
    setStep("starting");
    setTranscript("");
    try {
      const names = [...knownPeople, ...knownPlaces];
      const isRecorded = await versoBridge.invoke("startStory", { filePath, names });
      if (!isOpen.current) {
        // The person already chose another photo.
        await versoBridge.invoke("finishStory", {});
        return;
      }
      isListening.current = true;
      setKeepsVoice(isRecorded);
      setStep("listening");
    } catch (error) {
      setStep("idle");
      onError(error);
    }
  };

  const stop = async () => {
    if (!isListening.current) return;
    isListening.current = false;
    setStep("writing");
    try {
      const story = await versoBridge.invoke("finishStory", {});
      if (keepsVoice) onRecorded(story.isVoiceKept);
      if (!isOpen.current) return;
      if (story.transcript) {
        await told.fill(story.transcript);
        onNotice(story.isVoiceKept ? t.voiceKeptWithStoryNotice : t.storyReadyNotice);
      } else {
        onNotice(story.isVoiceKept ? t.voiceKeptNotice : t.storyNothingHeardNotice);
      }
    } catch (error) {
      onError(error);
    } finally {
      setStep("idle");
    }
  };
  const latestStop = useRef(stop);
  useEffect(() => {
    latestStop.current = stop;
  });

  useEffect(() => {
    isOpen.current = true;
    const unsubscribe = versoBridge.onStoryProgress((progress) => {
      if (!isListening.current) return;
      setTranscript(progress.transcript);
      // The microphone was unplugged: what was said until then is not lost.
      if (!progress.isListening) void latestStop.current();
    });
    return () => {
      isOpen.current = false;
      unsubscribe();
      void latestStop.current();
    };
  }, []);

  const hint = [
    t.voiceSpeakHint,
    keepsVoice && (hasVoice ? t.voiceWillReplaceHint : t.voiceWillStayHint),
  ];
  return (
    <div className="studio-voice-box">
      <button
        type="button"
        className="studio-voice-btn"
        disabled={step === "starting" || step === "writing"}
        onClick={() => void (step === "listening" ? stop() : start())}
      >
        <SfIcon name={step === "listening" ? "stop.fill" : "mic"} size={13} />
        <span>{step === "listening" ? t.voiceStopButton : t.voiceTellButton}</span>
      </button>
      {step === "listening" && (
        <p className="studio-voice-text" aria-live="polite">
          {transcript || hint.filter(Boolean).join(" ")}
        </p>
      )}
      {step === "writing" && (
        <p className="studio-voice-text" role="status">
          {t.voiceWritingLabel}
        </p>
      )}

      {step === "idle" && choices?.caption && (
        <SuggestionRow
          t={t}
          label={t.storyCompletedCaptionLabel}
          acceptLabel={t.storyOnlyAction}
          onAccept={() => {
            draft.setCaption(choices.story);
            settle("caption");
          }}
          other={{
            label: t.storyOldCaptionAction,
            onAccept: () => {
              draft.setCaption(choices.caption?.typed ?? "");
              settle("caption");
            },
          }}
        />
      )}
      {step === "idle" && choices?.date && (
        <SuggestionRow
          t={t}
          label={t.storyOtherDateLabel}
          acceptLabel={t.storyReplaceDateAction}
          onAccept={() => {
            draft.setDate(choices.date ?? "");
            settle("date");
          }}
          onDismiss={() => settle("date")}
        >
          <strong>{choices.date}</strong>
        </SuggestionRow>
      )}
      {step === "idle" && choices?.place && (
        <SuggestionRow
          t={t}
          label={t.storyOtherPlaceLabel}
          acceptLabel={t.storyReplacePlaceAction}
          onAccept={() => {
            if (choices.place) draft.setPlace(choices.place);
            settle("place");
          }}
          onDismiss={() => settle("place")}
        >
          <strong>{draftPlaceLabel(choices.place)}</strong>
        </SuggestionRow>
      )}
    </div>
  );
}
