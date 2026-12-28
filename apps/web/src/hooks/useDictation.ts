import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { UILanguage } from "../types/domain";
import { useLatest } from "./useLatest";

interface DictationOptions {
  language: UILanguage;
  unavailableMessage: string;
  onDone: (transcript: string) => void;
  onError: (error: unknown) => void;
}

/** Writes what the person says. The Mac recognizes the voice itself. */
export function useDictation({ language, unavailableMessage, onDone, onError }: DictationOptions) {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");

  useEffect(() => versoBridge.onVoiceTranscript((event) => setTranscript(event.transcript)), []);

  // Leaving the view must also release the microphone.
  const isListeningRef = useLatest(isListening);
  useEffect(
    () => () => {
      if (isListeningRef.current) void versoBridge.invoke("stopVoiceDictation").catch(() => {});
    },
    [isListeningRef],
  );

  const start = async () => {
    setTranscript("");
    const { started, error } = await versoBridge.invoke("startVoiceDictation", { language });
    if (started) setIsListening(true);
    else onError(error ?? unavailableMessage);
  };

  const stop = async () => {
    setIsListening(false);
    const result = await versoBridge.invoke("stopVoiceDictation");
    const text = result.transcript.trim() || transcript.trim();
    setTranscript("");
    if (text) onDone(text);
  };

  return {
    isListening,
    transcript,
    toggle: () => void (isListening ? stop() : start()).catch(onError),
  };
}
