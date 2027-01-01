import { useRef, useState } from "react";
import { versoBridge } from "../../bridge/client";
import { usePhotoVoice } from "../../hooks/usePhotoVoice";
import type { TranslationCatalog } from "../../i18n/types";
import { SfIcon } from "../SfIcons";

interface PhotoVoiceProps {
  /** The photo that the voice belongs to, when only one is selected. */
  filePath: string | null;
  /** Changes with the files of the folder. */
  version: unknown;
  t: TranslationCatalog;
  onRemove: (filePath: string, voicePath: string) => void;
  onError: (error: unknown) => void;
}

/** Plays the voice that stays beside a photo. */
export function PhotoVoice({ filePath, version, t, onRemove, onError }: PhotoVoiceProps) {
  const voicePath = usePhotoVoice(filePath, version);
  if (!filePath || !voicePath) return null;
  return (
    <div className="studio-voice-box">
      <VoicePlayer
        key={voicePath}
        filePath={filePath}
        t={t}
        onRemove={() => onRemove(filePath, voicePath)}
        onError={onError}
      />
    </div>
  );
}

interface VoicePlayerProps {
  filePath: string;
  t: TranslationCatalog;
  onRemove: () => void;
  onError: (error: unknown) => void;
}

/** The sound is read only when the person wants to hear it. */
function VoicePlayer({ filePath, t, onRemove, onError }: VoicePlayerProps) {
  const [sound, setSound] = useState<string | null>(null);

  const load = async () => {
    const voice = await versoBridge.invoke("getPhotoVoice", { filePath, withSound: true });
    setSound(voice.sound);
  };

  return (
    <div className="studio-voice-player">
      {sound ? (
        <SoundControls sound={sound} t={t} onError={onError} />
      ) : (
        <button
          type="button"
          className="studio-voice-btn"
          onClick={() => void load().catch(onError)}
        >
          <SfIcon name="play.fill" size={13} />
          <span>{t.voiceListenButton}</span>
        </button>
      )}
      <button
        type="button"
        className="btn btn-secondary studio-compact-btn"
        title={t.voiceRemoveAction}
        aria-label={t.voiceRemoveAction}
        onClick={onRemove}
      >
        <SfIcon name="trash" size={13} />
      </button>
    </div>
  );
}

function formatSeconds(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

interface SoundControlsProps {
  sound: string;
  t: TranslationCatalog;
  onError: (error: unknown) => void;
}

/** The controls of the system have no room in the panel: they would lose their time and slider. */
function SoundControls({ sound, t, onError }: SoundControlsProps) {
  const player = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);

  const toggle = () => {
    const audio = player.current;
    if (!audio) return;
    if (audio.paused) void audio.play().catch(onError);
    else audio.pause();
  };

  const label = isPlaying ? t.voicePauseButton : t.voiceListenButton;
  return (
    <div className="studio-voice-controls">
      <audio
        ref={player}
        src={sound}
        autoPlay
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
        onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => onError(t.voiceNotPlayable)}
      />
      <button
        type="button"
        className="studio-voice-toggle"
        title={label}
        aria-label={label}
        onClick={toggle}
      >
        <SfIcon name={isPlaying ? "pause.fill" : "play.fill"} size={13} />
      </button>
      <input
        type="range"
        min={0}
        max={duration}
        step={0.1}
        value={position}
        aria-label={t.voicePositionLabel}
        aria-valuetext={formatSeconds(position)}
        onChange={(event) => {
          const seconds = Number(event.target.value);
          setPosition(seconds);
          if (player.current) player.current.currentTime = seconds;
        }}
      />
      <span className="studio-voice-time">
        {formatSeconds(position)} / {formatSeconds(duration)}
      </span>
    </div>
  );
}
