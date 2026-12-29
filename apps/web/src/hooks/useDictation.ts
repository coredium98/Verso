import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { UILanguage } from "../types/domain";
import { useLatest } from "./useLatest";

interface DictationOptions {
  language: UILanguage;
  /** The photo that the voice stays with. */
  filePath: string | null;
  unavailableMessage: string;
  /** Without words, the voice can still be kept. */
  onDone: (transcript: string, isVoiceKept: boolean) => void;
  onError: (error: unknown) => void;
}

/** Writes what the person says. The Mac recognizes the voice itself. */
export function useDictation({
  language,
  filePath,
  unavailableMessage,
  onDone,
  onError,
}: DictationOptions) {
  const [isListening, setIsListening] = useState(false);
  const [keepsVoice, setKeepsVoice] = useState(false);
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
    const answer = await versoBridge.invoke("startVoiceDictation", { language, filePath });
    setKeepsVoice(answer.keepsVoice);
    if (answer.started) setIsListening(true);
    else onError(answer.error ?? unavailableMessage);
  };

  const stop = async () => {
    setIsListening(false);
    const result = await versoBridge.invoke("stopVoiceDictation");
    const text = result.transcript.trim() || transcript.trim();
    setTranscript("");
    onDone(text, result.isVoiceKept);
  };

  return {
    isListening,
    keepsVoice,
    transcript,
    toggle: () => void (isListening ? stop() : start()).catch(onError),
  };
}
