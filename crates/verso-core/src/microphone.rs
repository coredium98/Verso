//! What the microphone hears. Only Windows needs it here: on macOS, Swift listens.

/// The microphone gives its sounds at this rate, on one channel, from -1 to 1.
pub const SAMPLE_RATE: u32 = 48_000;

#[derive(Debug, PartialEq)]
pub enum MicrophoneError {
    Missing,
    /// The person, or their organization, keeps the apps away from it.
    Refused,
    Other(String),
}

/// Receives each new sound.
pub type SoundListener = Box<dyn FnMut(&[f32]) + Send>;

#[cfg(windows)]
pub use windows_audio::{compress, Microphone};

#[cfg(not(windows))]
pub use elsewhere::{compress, Microphone};

#[cfg(not(windows))]
mod elsewhere {
    use super::{MicrophoneError, SoundListener};
    use std::path::Path;

    /// The apps of the other systems listen by themselves.
    pub struct Microphone;

    impl Microphone {
        pub fn start(_on_sound: SoundListener) -> Result<Self, MicrophoneError> {
            Err(MicrophoneError::Missing)
        }

        pub fn stop(self) {}
    }

    pub fn compress(_recording: &Path, _compressed: &Path) -> Result<(), String> {
        Err("only Windows compresses a recording here".into())
    }
}

#[cfg(windows)]
mod windows_audio {
    use super::{MicrophoneError, SoundListener, SAMPLE_RATE};
    use std::fs::File;
    use std::path::Path;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc::{channel, Sender};
    use std::sync::Arc;
    use std::thread::{self, JoinHandle};
    use std::time::Duration;
    use windows::core::{Error, Result, HRESULT, HSTRING};
    use windows::Media::MediaProperties::{AudioEncodingQuality, MediaEncodingProfile};
    use windows::Media::Transcoding::MediaTranscoder;
    use windows::Storage::StorageFile;
    use windows::Win32::Foundation::{ERROR_NOT_FOUND, E_ACCESSDENIED};
    use windows::Win32::Media::Audio::{
        eCapture, eConsole, IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator,
        MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED,
        AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM, AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, WAVEFORMATEX,
    };
    use windows::Win32::Media::Multimedia::WAVE_FORMAT_IEEE_FLOAT;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
    };

    /// Windows keeps this much sound when Verso is late, in units of 100 nanoseconds.
    const KEPT_SOUND: i64 = 10_000_000;

    /// Room for a short pause between two looks at what was heard.
    const PAUSE: Duration = Duration::from_millis(20);

    impl From<Error> for MicrophoneError {
        fn from(error: Error) -> Self {
            match error.code() {
                code if code == HRESULT::from_win32(ERROR_NOT_FOUND.0) => Self::Missing,
                E_ACCESSDENIED => Self::Refused,
                _ => Self::Other(error.to_string()),
            }
        }
    }

    /// Listens to the usual microphone of the person, until `stop`.
    pub struct Microphone {
        is_over: Arc<AtomicBool>,
        worker: JoinHandle<()>,
    }

    impl Microphone {
        /// `on_sound` is dropped when nothing more can be heard, even when the person unplugs it.
        pub fn start(on_sound: SoundListener) -> std::result::Result<Self, MicrophoneError> {
            let is_over = Arc::new(AtomicBool::new(false));
            let (started, answer) = channel();
            let until = Arc::clone(&is_over);
            let worker = thread::Builder::new()
                .name("verso-microphone".into())
                .spawn(move || listen(on_sound, &until, &started))
                .map_err(|error| MicrophoneError::Other(error.to_string()))?;
            answer.recv().map_err(|error| MicrophoneError::Other(error.to_string()))??;
            Ok(Self { is_over, worker })
        }

        pub fn stop(self) {
            self.is_over.store(true, Ordering::Relaxed);
            let _ = self.worker.join();
        }
    }

    /// Windows wants the microphone to be used by the thread that opened it.
    fn listen(mut on_sound: SoundListener, is_over: &AtomicBool, started: &Sender<Result<()>>) {
        unsafe {
            if let Err(error) = CoInitializeEx(None, COINIT_MULTITHREADED).ok() {
                let _ = started.send(Err(error));
                return;
            }
            match open() {
                Ok((client, capture)) => {
                    let _ = started.send(Ok(()));
                    while !is_over.load(Ordering::Relaxed) {
                        thread::sleep(PAUSE);
                        if let Err(error) = read(&capture, &mut on_sound) {
                            eprintln!("The microphone stopped: {error}");
                            break;
                        }
                    }
                    let _ = client.Stop();
                }
                Err(error) => drop(started.send(Err(error))),
            }
            CoUninitialize();
        }
    }

    unsafe fn open() -> Result<(IAudioClient, IAudioCaptureClient)> {
        const SAMPLE_BYTES: u16 = size_of::<f32>() as u16;
        let format = WAVEFORMATEX {
            wFormatTag: WAVE_FORMAT_IEEE_FLOAT as u16,
            nChannels: 1,
            nSamplesPerSec: SAMPLE_RATE,
            nAvgBytesPerSec: SAMPLE_RATE * u32::from(SAMPLE_BYTES),
            nBlockAlign: SAMPLE_BYTES,
            wBitsPerSample: SAMPLE_BYTES * 8,
            cbSize: 0,
        };
        unsafe {
            let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let device = devices.GetDefaultAudioEndpoint(eCapture, eConsole)?;
            let client: IAudioClient = device.Activate(CLSCTX_ALL, None)?;
            // Windows turns the sounds of any microphone into this format.
            let conversion = AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
            client.Initialize(AUDCLNT_SHAREMODE_SHARED, conversion, KEPT_SOUND, 0, &format, None)?;
            let capture: IAudioCaptureClient = client.GetService()?;
            client.Start()?;
            Ok((client, capture))
        }
    }

    /// Gives everything that was heard since the last time.
    unsafe fn read(capture: &IAudioCaptureClient, on_sound: &mut SoundListener) -> Result<()> {
        unsafe {
            while capture.GetNextPacketSize()? > 0 {
                let (mut sound, mut count, mut flags) = (std::ptr::null_mut(), 0, 0);
                capture.GetBuffer(&mut sound, &mut count, &mut flags, None, None)?;
                let is_silent = flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0;
                if count > 0 && is_silent {
                    // What the memory holds means nothing then.
                    on_sound(&vec![0.0; count as usize]);
                } else if count > 0 {
                    on_sound(std::slice::from_raw_parts(sound.cast::<f32>(), count as usize));
                }
                capture.ReleaseBuffer(count)?;
            }
        }
        Ok(())
    }

    fn file(path: &Path) -> Result<StorageFile> {
        // Windows Runtime refuses paths written with slashes.
        let path = HSTRING::from(path.to_string_lossy().replace('/', "\\"));
        StorageFile::GetFileFromPathAsync(&path)?.join()
    }

    /// Writes a recording again as `.m4a`, which takes ten times less room.
    pub fn compress(recording: &Path, compressed: &Path) -> std::result::Result<(), String> {
        // Windows only writes in a file that exists.
        File::create_new(compressed).map_err(|error| error.to_string())?;
        let write = || -> Result<Option<String>> {
            let profile = MediaEncodingProfile::CreateM4a(AudioEncodingQuality::Medium)?;
            let sound = profile.Audio()?;
            sound.SetChannelCount(1)?;
            sound.SetSampleRate(SAMPLE_RATE)?;
            sound.SetBitrate(96_000)?;
            let transcoder = MediaTranscoder::new()?;
            let work = transcoder.PrepareFileTranscodeAsync(&file(recording)?, &file(compressed)?, &profile)?.join()?;
            if !work.CanTranscode()? {
                return Ok(Some(format!("Windows cannot write this sound: {:?}", work.FailureReason()?)));
            }
            work.TranscodeAsync()?.join()?;
            Ok(None)
        };
        write().map_err(|error| error.to_string())?.map_or(Ok(()), Err)
    }
}
