//! Listens to the story of a photo: writes it while the person speaks, and records the voice.

use crate::dictation::{Dictation, SAMPLE_RATE as DICTATION_RATE};
use crate::local_models::lock;
use crate::microphone::{compress, Microphone, MicrophoneError, SAMPLE_RATE};
use crate::safe_file::temporary_sibling;
use crate::voice;
use serde::Serialize;
use std::f32::consts::PI;
use std::fs::{self, File};
use std::io::{self, BufWriter, Seek, SeekFrom, Write};
use std::path::PathBuf;
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex};

/// Shorter than this, the person only pressed the button by mistake.
const SHORTEST_SECONDS: f32 = 1.0;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryProgressDTO {
    pub transcript: String,
    /// False once the microphone stopped by itself, for example when it was unplugged.
    pub is_listening: bool,
}

/// Receives the text while the person speaks.
pub type StoryListener = Arc<dyn Fn(StoryProgressDTO) + Send + Sync>;

/// What a person said about a photo.
pub struct ToldStory {
    pub transcript: String,
    pub voice: Option<RecordedVoice>,
    /// Why there is no text, when it is not because the person said nothing.
    pub failure: Option<String>,
}

pub struct RecordedVoice {
    pub photo: PathBuf,
    /// A temporary file, which the caller removes. The path comes with the reason of a failure.
    pub recording: Result<PathBuf, (PathBuf, String)>,
}

#[derive(Default)]
pub struct Storyteller {
    listener: Mutex<Option<StoryListener>>,
    current: Mutex<Option<Story>>,
}

struct Story {
    /// The voice stays beside this photo.
    photo: Option<PathBuf>,
    dictation: Dictation,
    microphone: Microphone,
    recording: Arc<Mutex<Option<Recording>>>,
}

impl Storyteller {
    pub fn set_listener(&self, listener: StoryListener) {
        *lock(&self.listener) = Some(listener);
    }

    /// Listens until `finish`. With a photo, the voice is recorded too. Returns whether it is.
    pub fn start(&self, language: &str, names: Vec<String>, photo: Option<PathBuf>) -> Result<bool, MicrophoneError> {
        let mut current = lock(&self.current);
        let listener = lock(&self.listener).clone();
        let text = Arc::new(Mutex::new(String::new()));
        let (shown, tell) = (Arc::clone(&text), listener.clone());
        let on_text = move |new: &str| {
            *lock(&shown) = new.to_string();
            if let Some(tell) = &tell {
                tell(StoryProgressDTO { transcript: new.to_string(), is_listening: true });
            }
        };
        let dictation = Dictation::start(language, names, Box::new(on_text)).map_err(MicrophoneError::Other)?;
        // Without room for the recording, the person can still dictate.
        let recording = photo.as_ref().and_then(|_| Recording::start().ok());
        let is_recorded = recording.is_some();
        let recording = Arc::new(Mutex::new(recording));
        let mut ear = Ear::new(dictation.sounds(), Arc::clone(&recording));
        let end = EndOfSound { text, listener };
        let on_sound = move |sound: &[f32]| {
            let _until_the_end = &end;
            ear.hear(sound);
        };
        let microphone = match Microphone::start(Box::new(on_sound)) {
            Ok(microphone) => microphone,
            Err(error) => {
                if let Some(recording) = lock(&recording).take() {
                    recording.discard();
                }
                return Err(error);
            }
        };
        *current = Some(Story { photo, dictation, microphone, recording });
        Ok(is_recorded)
    }

    /// Stops listening. `None` when nobody was telling a story.
    pub fn finish(&self) -> Option<ToldStory> {
        let Story { photo, dictation, microphone, recording } = lock(&self.current).take()?;
        // The microphone lets go of the sounds: the dictation waits for that.
        microphone.stop();
        let recording = lock(&recording).take();
        let voice = photo.zip(recording).and_then(|(photo, recording)| {
            Some(RecordedVoice { photo, recording: recording.finish().transpose()? })
        });
        let (transcript, failure) = match dictation.finish() {
            Ok(transcript) => (transcript, None),
            Err(error) => (String::new(), Some(error)),
        };
        Some(ToldStory { transcript, voice, failure })
    }
}

/// Dropped with the last sound.
struct EndOfSound {
    text: Arc<Mutex<String>>,
    listener: Option<StoryListener>,
}

impl Drop for EndOfSound {
    fn drop(&mut self) {
        if let Some(tell) = &self.listener {
            tell(StoryProgressDTO { transcript: lock(&self.text).clone(), is_listening: false });
        }
    }
}

/// Gives what the microphone hears to the dictation and to the recording.
struct Ear {
    narrow: Narrower,
    dictation: Sender<Vec<f32>>,
    recording: Arc<Mutex<Option<Recording>>>,
}

impl Ear {
    fn new(dictation: Sender<Vec<f32>>, recording: Arc<Mutex<Option<Recording>>>) -> Self {
        Self { narrow: Narrower::new(), dictation, recording }
    }

    fn hear(&mut self, sound: &[f32]) {
        let _ = self.dictation.send(self.narrow.next(sound));
        if let Some(recording) = lock(&self.recording).as_mut() {
            recording.write(sound);
        }
    }
}

/// Keeps one sample out of three, once the sounds too high for that are gone.
struct Narrower {
    filter: Vec<f32>,
    /// The end of the sounds before, which the next ones need.
    kept: Vec<f32>,
}

impl Narrower {
    const STEP: usize = (SAMPLE_RATE / DICTATION_RATE) as usize;
    const TAPS: usize = 95;
    /// A little under half of the new rate.
    const HIGHEST: f32 = 7_200.0;

    fn new() -> Self {
        let middle = (Self::TAPS / 2) as f32;
        let cut = 2.0 * Self::HIGHEST / SAMPLE_RATE as f32;
        let weight = |index: usize| {
            let x = index as f32 - middle;
            let wave = if x == 0.0 { cut } else { (PI * cut * x).sin() / (PI * x) };
            wave * (0.5 + 0.5 * (PI * x / (middle + 1.0)).cos())
        };
        let filter: Vec<f32> = (0..Self::TAPS).map(weight).collect();
        let total: f32 = filter.iter().sum();
        Self { filter: filter.iter().map(|weight| weight / total).collect(), kept: vec![0.0; Self::TAPS - 1] }
    }

    fn next(&mut self, sound: &[f32]) -> Vec<f32> {
        self.kept.extend_from_slice(sound);
        let count = (self.kept.len() + 1).saturating_sub(Self::TAPS).div_ceil(Self::STEP);
        let at = |index: usize| {
            let heard = &self.kept[index * Self::STEP..];
            self.filter.iter().zip(heard).map(|(weight, sample)| weight * sample).sum()
        };
        let narrow = (0..count).map(at).collect();
        self.kept.drain(..count * Self::STEP);
        narrow
    }
}

/// The voice as it comes, so nothing is lost when Verso stops in the middle.
struct Recording {
    path: PathBuf,
    file: BufWriter<File>,
    samples: u32,
    failure: Option<String>,
}

impl Recording {
    const HEADER: u32 = 44;

    fn start() -> io::Result<Self> {
        let path = temporary_sibling(&std::env::temp_dir().join("voice.wav"));
        let file = BufWriter::new(File::create_new(&path)?);
        let mut recording = Self { path, file, samples: 0, failure: None };
        recording.file.write_all(&recording.header())?;
        Ok(recording)
    }

    /// A WAV file: one channel of whole numbers on 16 bits.
    fn header(&self) -> Vec<u8> {
        let size = self.samples * 2;
        let mut header = b"RIFF".to_vec();
        header.extend((Self::HEADER - 8 + size).to_le_bytes());
        header.extend(b"WAVEfmt ");
        header.extend(16_u32.to_le_bytes());
        header.extend([1_u16, 1].iter().flat_map(|number| number.to_le_bytes()));
        header.extend([SAMPLE_RATE, SAMPLE_RATE * 2].iter().flat_map(|number| number.to_le_bytes()));
        header.extend([2_u16, 16].iter().flat_map(|number| number.to_le_bytes()));
        header.extend(b"data");
        header.extend(size.to_le_bytes());
        header
    }

    fn write(&mut self, sound: &[f32]) {
        let bytes: Vec<u8> = sound
            .iter()
            .flat_map(|sample| ((sample.clamp(-1.0, 1.0) * f32::from(i16::MAX)) as i16).to_le_bytes())
            .collect();
        match self.file.write_all(&bytes) {
            Ok(()) => self.samples += sound.len() as u32,
            // A full disk must not stop the dictation. The person learns it at the end.
            Err(error) => drop(self.failure.get_or_insert(error.to_string())),
        }
    }

    fn discard(self) {
        let Self { path, file, .. } = self;
        drop(file);
        let _ = fs::remove_file(path);
    }

    fn close(&mut self) -> io::Result<()> {
        let header = self.header();
        self.file.seek(SeekFrom::Start(0))?;
        self.file.write_all(&header)?;
        self.file.flush()
    }

    /// The compressed recording, or nothing when it is too short.
    fn finish(mut self) -> Result<Option<PathBuf>, (PathBuf, String)> {
        if (self.samples as f32) < SHORTEST_SECONDS * SAMPLE_RATE as f32 {
            self.discard();
            return Ok(None);
        }
        let closed = self.close();
        let Self { path, file, failure, .. } = self;
        drop(file);
        if let Some(error) = failure.or(closed.err().map(|error| error.to_string())) {
            return Err((path, error));
        }
        let compressed = path.with_extension(voice::EXTENSION);
        match compress(&path, &compressed) {
            Ok(()) => {
                let _ = fs::remove_file(&path);
                Ok(Some(compressed))
            }
            Err(error) => {
                let _ = fs::remove_file(&compressed);
                Err((path, error))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;
    use std::sync::mpsc::channel;

    /// The first voice of this Mac for a language, such as `fr_CA`, or for the same one elsewhere.
    fn voice_of(language: &str) -> String {
        let voices = Command::new("say").args(["-v", "?"]).output().unwrap().stdout;
        let voices = String::from_utf8(voices).unwrap();
        // "Amélie (French (Canada)) fr_CA    # Bonjour! ..."
        let named = |wanted: &str| {
            let of_voice = voices.lines().filter_map(|line| line.split_once('#')?.0.trim().rsplit_once(' '));
            let mut found = of_voice.filter(|(_, spoken)| spoken.starts_with(wanted)).map(|(name, _)| name.trim());
            // The other voices of a Mac are made for fun.
            let clear = ["Amélie", "Thomas", "Samantha"];
            found.clone().find(|name| clear.iter().any(|voice| name.starts_with(voice))).or_else(|| found.next())
        };
        named(language).or_else(|| named(&language[..2])).expect("no voice for this language").to_string()
    }

    /// The computer says this aloud, in a file.
    fn spoken(text: &str, language: &str) -> Vec<f32> {
        let file = temporary_sibling(&std::env::temp_dir().join("said.wav"));
        let spoken = if cfg!(windows) {
            let script = format!(
                "Add-Type -AssemblyName System.Speech
                $voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
                $voice.SelectVoiceByHints('NotSet', 'NotSet', 0, '{language}')
                $format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo({SAMPLE_RATE}, 'Sixteen', 'Mono')
                $voice.SetOutputToWaveFile('{}', $format)
                $voice.Speak('{text}')
                $voice.Dispose()",
                file.display()
            );
            Command::new("powershell").args(["-NoProfile", "-Command", &script]).status()
        } else {
            let voice = voice_of(&language.replace('-', "_"));
            let format = format!("--data-format=LEI16@{SAMPLE_RATE}");
            Command::new("say").args(["-v", &voice, "-o"]).arg(&file).args([&format, text]).status()
        };
        assert!(spoken.unwrap().success());
        let bytes = fs::read(&file).unwrap();
        fs::remove_file(&file).unwrap();
        let start = bytes.windows(4).position(|name| name == b"data").unwrap() + 8;
        let samples = bytes[start..].chunks_exact(2);
        samples.map(|sample| f32::from(i16::from_le_bytes([sample[0], sample[1]])) / 32_768.0).collect()
    }

    /// Everything that `Storyteller` does, with this sound in place of the one of a microphone.
    fn tell(sound: &[f32], language: &str, names: &[&str]) -> (String, Vec<String>, Recording) {
        let (told, texts) = channel();
        let on_text = move |text: &str| told.send(text.to_string()).unwrap();
        let names = names.iter().map(|name| name.to_string()).collect();
        let dictation = Dictation::start(language, names, Box::new(on_text)).unwrap();
        let recording = Arc::new(Mutex::new(Some(Recording::start().unwrap())));
        let mut ear = Ear::new(dictation.sounds(), Arc::clone(&recording));
        sound.chunks(960).for_each(|part| ear.hear(part));
        // `finish` skips the live text that nobody would read.
        let seconds = sound.len() as u64 / u64::from(SAMPLE_RATE);
        let live = texts.recv_timeout(std::time::Duration::from_secs(60 + seconds)).unwrap();
        drop(ear);
        let text = dictation.finish().unwrap();
        let recording = lock(&recording).take().unwrap();
        (text, [live].into_iter().chain(texts).collect(), recording)
    }

    #[test]
    fn writes_and_records_what_a_person_says() {
        let sound = spoken("We went to the lake in the summer of 1985 with my mother and my father.", "en-US");
        let (text, live, mut recording) = tell(&sound, "en", &[]);
        for word in ["lake", "summer", "1985", "mother", "father"] {
            assert!(text.to_lowercase().contains(word), "no “{word}” in “{text}”");
        }
        assert!(!live[0].is_empty());

        // The recording is a sound file as long as what was said.
        recording.close().unwrap();
        let bytes = fs::read(&recording.path).unwrap();
        assert_eq!(bytes.len(), Recording::HEADER as usize + sound.len() * 2);
        assert_eq!(&bytes[40..44], (sound.len() as u32 * 2).to_le_bytes());
        if cfg!(windows) {
            let compressed = recording.finish().unwrap().unwrap();
            let sound = fs::read(&compressed).unwrap();
            assert_eq!(&sound[4..8], b"ftyp");
            assert!(sound.len() > 4_000 && sound.len() < bytes.len() / 2, "{} bytes", sound.len());
            fs::remove_file(compressed).unwrap();
        } else {
            recording.discard();
        }
    }

    /// Windows only has the voices of its own language.
    #[cfg(target_os = "macos")]
    #[test]
    fn understands_french_and_spells_the_names_of_the_archive() {
        let sound = spoken("C'était l'été 1972 au chalet de Baie-Saint-Paul, avec mon frère Yvon.", "fr-CA");
        let (text, _, recording) = tell(&sound, "fr", &["Yvon", "Baie-Saint-Paul"]);
        recording.discard();
        for word in ["été 1972", "halet", "Baie-Saint-Paul", "Yvon"] {
            assert!(text.contains(word), "no “{word}” in “{text}”");
        }
    }

    #[test]
    fn a_short_recording_leaves_nothing_behind() {
        let mut recording = Recording::start().unwrap();
        recording.write(&vec![0.5; SAMPLE_RATE as usize / 2]);
        let path = recording.path.clone();
        assert!(path.is_file());
        assert_eq!(recording.finish(), Ok(None));
        assert!(!path.exists());
    }

    #[test]
    fn a_lower_rate_keeps_the_voice_and_removes_what_is_too_high() {
        let loudness_of = |pitch: f32| {
            let wave: Vec<f32> = (0..SAMPLE_RATE)
                .map(|index| (2.0 * PI * pitch * index as f32 / SAMPLE_RATE as f32).sin())
                .collect();
            let mut narrower = Narrower::new();
            // The pieces of a microphone do not all have the same length.
            let narrow: Vec<f32> = wave.chunks(1_001).flat_map(|part| narrower.next(part)).collect();
            assert!(narrow.len().abs_diff(DICTATION_RATE as usize) <= 1, "{}", narrow.len());
            let heard = &narrow[100..];
            (2.0 * heard.iter().map(|sample| sample * sample).sum::<f32>() / heard.len() as f32).sqrt()
        };
        for pitch in [200.0, 1_000.0, 4_000.0] {
            assert!((loudness_of(pitch) - 1.0).abs() < 0.03, "{pitch} Hz: {}", loudness_of(pitch));
        }
        for pitch in [9_000.0, 12_000.0, 20_000.0] {
            assert!(loudness_of(pitch) < 0.01, "{pitch} Hz: {}", loudness_of(pitch));
        }
    }
}
