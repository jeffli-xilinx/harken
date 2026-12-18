//! On-device dictation for the macOS desktop app.
//!
//! Records from the default input device with CoreAudio (via cpal) and transcribes with a
//! local Whisper model (whisper.cpp). Audio stays in memory on this Mac: it is never written
//! to disk and never sent over the network. No model is downloaded automatically; the user
//! places a ggml model file in the app's `models` directory.
use serde_json::Value;
use tauri::Manager;

#[cfg(not(target_os = "macos"))]
mod imp {
    use super::*;
    use serde_json::json;
    const NO: &str = "On-device dictation is only available on macOS.";
    #[derive(Default)]
    pub struct NativeStt;
    impl NativeStt {
        pub fn status(&self, _dir: Option<std::path::PathBuf>) -> Value {
            json!({"available": false, "recorder": false, "reason": NO})
        }
        pub fn prepare(&self) -> Result<(), String> { Err(NO.into()) }
        pub fn start(&self) -> Result<(), String> { Err(NO.into()) }
        pub fn stop(&self) -> Result<Value, String> { Err(NO.into()) }
        pub fn transcribe(&self, _dir: Option<std::path::PathBuf>, _vocabulary: String) -> Result<Value, String> { Err(NO.into()) }
        pub fn wav(&self) -> Result<Value, String> { Err(NO.into()) }
        pub fn level(&self) -> f32 { 0.0 }
        pub fn devices(&self) -> Value { json!({"devices": [], "default": null, "selected": null, "active": null}) }
        pub fn set_device(&self, _name: Option<String>) -> Result<(), String> { Err(NO.into()) }
        pub fn keep_warm(&self, _on: bool) -> Result<(), String> { Err(NO.into()) }
        pub fn discard(&self) {}
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use super::*;
    use base64::Engine;
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    use serde_json::json;
    use std::{
        path::{Path, PathBuf},
        sync::{
            atomic::{AtomicBool, Ordering},
            mpsc, Arc, Mutex,
        },
        time::{Duration, Instant},
    };
    use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

    const WHISPER_RATE: usize = 16_000;
    const MAX_SECONDS: usize = 60;

    enum Cmd {
        Prepare(mpsc::Sender<Result<(), String>>),
        Start(mpsc::Sender<Result<(u32, String), String>>),
        SetDevice(Option<String>, mpsc::Sender<Result<(), String>>),
        /// Keep the input running between recordings (hands-free): captured audio is still only stored while recording.
        Warm(bool, mpsc::Sender<Result<(), String>>),
        Stop(mpsc::Sender<()>),
    }

    /// One thread owns the (non-Send) cpal stream for the life of the app. The stream is opened
    /// ahead of time and kept paused, so pressing record only has to resume it: opening a CoreAudio
    /// input takes seconds on a busy Mac, resuming one takes milliseconds. While paused the
    /// microphone is not capturing and macOS shows no recording indicator.
    struct Worker {
        tx: mpsc::Sender<Cmd>,
        samples: Arc<Mutex<Vec<f32>>>,
    }

    /// Shared with the audio callback: samples are stored only while this is true, so a stream that is kept running
    /// (warm) between recordings does not keep any audio.
    type Capturing = Arc<AtomicBool>;

    struct Open {
        stream: cpal::Stream,
        name: String,
        rate: u32,
        first: Arc<AtomicBool>,
        /// Set by CoreAudio's error callback (device unplugged, headset reconnected): the stream is dead.
        broken: Arc<AtomicBool>,
        /// What was asked for when this stream was opened (None = system default).
        requested: Option<String>,
    }

    #[derive(Default)]
    struct Inner {
        worker: Option<Worker>,
        recording: Option<(u32, Instant)>,
        /// Microphone chosen by the user (None = automatic) and the one actually in use.
        selected: Option<String>,
        active: Option<String>,
        audio: Option<Vec<f32>>,
        model: Option<(PathBuf, Arc<WhisperContext>)>,
    }

    #[derive(Default)]
    pub struct NativeStt(Mutex<Inner>);

    /// Largest `ggml-*.bin` in the models directory (or HARKEN_MAC_WHISPER_MODEL).
    fn find_model(dir: &Option<PathBuf>) -> Option<PathBuf> {
        if let Some(path) = std::env::var_os("HARKEN_MAC_WHISPER_MODEL") {
            let path = PathBuf::from(path);
            if path.is_file() { return Some(path); }
        }
        let dir = dir.as_ref()?.join("models");
        let mut best: Option<(u64, PathBuf)> = None;
        for entry in std::fs::read_dir(dir).ok()?.flatten() {
            let path = entry.path();
            let name = path.file_name()?.to_string_lossy().to_string();
            if !(name.starts_with("ggml-") && name.ends_with(".bin")) { continue; }
            let size = entry.metadata().ok()?.len();
            if size > 10_000_000 && best.as_ref().map_or(true, |(s, _)| size > *s) { best = Some((size, path)); }
        }
        best.map(|(_, p)| p)
    }

    fn model_label(path: &Path) -> String {
        let name = path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        format!("Whisper {} / on this Mac", name.trim_start_matches("ggml-"))
    }

    fn worker(inner: &mut Inner) -> &Worker {
        inner.worker.get_or_insert_with(|| {
            let (tx, rx) = mpsc::channel();
            let samples = Arc::new(Mutex::new(Vec::<f32>::new()));
            let (samples2, capturing) = (samples.clone(), Capturing::default());
            std::thread::spawn(move || worker_loop(rx, samples2, capturing));
            Worker { tx, samples }
        })
    }

    impl NativeStt {
        pub fn status(&self, dir: Option<PathBuf>) -> Value {
            match find_model(&dir) {
                Some(path) => json!({"available": true, "recorder": true, "model": model_label(&path)}),
                None => json!({
                    "available": false,
                    // The recorder needs no model: it can still feed a server provider.
                    "recorder": true,
                    "reason": "No Whisper model found. Put a ggml model such as ggml-small.en.bin in the app's models directory.",
                    "models_dir": dir.map(|d| d.join("models").to_string_lossy().to_string()),
                }),
            }
        }

        /// Open the microphone ahead of time (paused). Safe to call repeatedly.
        pub fn prepare(&self) -> Result<(), String> {
            let mut inner = self.0.lock().map_err(|_| "Dictation state unavailable")?;
            let (reply, wait) = mpsc::channel();
            worker(&mut inner).tx.send(Cmd::Prepare(reply)).map_err(|_| "Microphone worker stopped.")?;
            wait.recv_timeout(Duration::from_secs(20)).map_err(|_| "Microphone did not open.".to_string())?
        }

        pub fn start(&self) -> Result<(), String> {
            let mut inner = self.0.lock().map_err(|_| "Dictation state unavailable")?;
            if inner.recording.is_some() { return Err("Already recording.".into()); }
            inner.audio = None;
            let (reply, wait) = mpsc::channel();
            worker(&mut inner).tx.send(Cmd::Start(reply)).map_err(|_| "Microphone worker stopped.")?;
            // Returns only once audio is really flowing, so the UI never shows "recording" early.
            let (rate, device) = wait
                .recv_timeout(Duration::from_secs(20))
                .map_err(|_| "Microphone did not start. Check Sound input and microphone permission.".to_string())??;
            inner.recording = Some((rate, Instant::now()));
            inner.active = Some(device);
            Ok(())
        }

        pub fn stop(&self) -> Result<Value, String> {
            let (rate, started, tx, samples) = {
                let mut inner = self.0.lock().map_err(|_| "Dictation state unavailable")?;
                let (rate, started) = inner.recording.take().ok_or("Not recording.")?;
                let w = inner.worker.as_ref().ok_or("Not recording.")?;
                (rate, started, w.tx.clone(), w.samples.clone())
            };
            let (reply, wait) = mpsc::channel();
            tx.send(Cmd::Stop(reply)).map_err(|_| "Microphone worker stopped.")?;
            let _ = wait.recv_timeout(Duration::from_secs(5));
            let raw = std::mem::take(&mut *samples.lock().map_err(|_| "Audio unavailable")?);
            let audio = resample(&raw, rate);
            let seconds = audio.len() as f32 / WHISPER_RATE as f32;
            let peak = audio.iter().fold(0f32, |m, v| m.max(v.abs()));
            let wall = started.elapsed().as_secs_f32();
            self.0.lock().map_err(|_| "Dictation state unavailable")?.audio = Some(audio);
            let device = self.0.lock().ok().and_then(|i| i.active.clone());
            Ok(json!({"seconds": seconds, "wall_seconds": wall, "peak": peak, "input_rate": rate, "device": device}))
        }

        pub fn transcribe(&self, dir: Option<PathBuf>, vocabulary: String) -> Result<Value, String> {
            let (audio, cached) = {
                let inner = self.0.lock().map_err(|_| "Dictation state unavailable")?;
                (inner.audio.clone().ok_or("No recording to transcribe.")?, inner.model.clone())
            };
            let path = find_model(&dir).ok_or("No Whisper model found in the app's models directory.")?;
            let ctx = match cached {
                Some((p, ctx)) if p == path => ctx,
                _ => {
                    let ctx = Arc::new(
                        WhisperContext::new_with_params(&path, WhisperContextParameters::default())
                            .map_err(|_| "Cannot load the Whisper model.".to_string())?,
                    );
                    self.0.lock().map_err(|_| "Dictation state unavailable")?.model = Some((path.clone(), ctx.clone()));
                    ctx
                }
            };
            let hinted = !vocabulary.trim().is_empty();
            if audio.len() < WHISPER_RATE / 4 {
                return Ok(json!({"provider": "mac", "model": model_label(&path), "context": hinted, "text": ""}));
            }
            let mut state = ctx.create_state().map_err(|_| "Cannot start transcription.".to_string())?;
            let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
            params.set_language(Some("en"));
            params.set_print_special(false);
            params.set_print_progress(false);
            params.set_print_realtime(false);
            params.set_print_timestamps(false);
            params.set_no_context(true);
            params.set_temperature(0.0);
            params.set_n_threads(std::thread::available_parallelism().map_or(4, |n| n.get().min(8)) as i32);
            if hinted { params.set_initial_prompt(vocabulary.trim()); }
            state.full(params, &audio).map_err(|_| "Transcription failed.".to_string())?;
            let mut text = String::new();
            for segment in state.as_iter() {
                if let Ok(piece) = segment.to_str() { if !is_annotation(piece) { text.push_str(piece); } }
            }
            Ok(json!({"provider": "mac", "model": model_label(&path), "context": hinted, "text": text.trim()}))
        }

        /// The last recording as a 16 kHz mono 16-bit WAV, for sending to a server provider. The audio
        /// stays in memory here; the caller decides where it goes.
        pub fn wav(&self) -> Result<Value, String> {
            let inner = self.0.lock().map_err(|_| "Dictation state unavailable")?;
            let audio = inner.audio.as_ref().ok_or("No recording to send.")?;
            let bytes = encode_wav(audio);
            Ok(json!({
                "mime": "audio/wav",
                "audio_base64": base64::engine::general_purpose::STANDARD.encode(bytes),
                "seconds": audio.len() as f32 / WHISPER_RATE as f32,
            }))
        }

        /// Input devices for the Voice settings picker. `selected` is the user's choice (null = automatic),
        /// `active` the device used by the last recording.
        pub fn devices(&self) -> Value {
            let host = cpal::default_host();
            let devices: Vec<String> = host.input_devices().map(|all| all.filter_map(|d| d.name().ok()).collect()).unwrap_or_default();
            let default = host.default_input_device().and_then(|d| d.name().ok());
            let (selected, active) = self.0.try_lock().map(|i| (i.selected.clone(), i.active.clone())).unwrap_or((None, None));
            json!({"devices": devices, "default": default, "selected": selected, "active": active,
                   "default_is_bluetooth": default_input_is_bluetooth()})
        }

        /// Choose the microphone (None = automatic) and reopen the paused stream on it.
        pub fn set_device(&self, name: Option<String>) -> Result<(), String> {
            let mut inner = self.0.lock().map_err(|_| "Dictation state unavailable")?;
            if inner.recording.is_some() { return Err("Stop recording before changing the microphone.".into()); }
            inner.selected = name.clone();
            let (reply, wait) = mpsc::channel();
            worker(&mut inner).tx.send(Cmd::SetDevice(name, reply)).map_err(|_| "Microphone worker stopped.")?;
            wait.recv_timeout(Duration::from_secs(20)).map_err(|_| "Microphone did not open.".to_string())?
        }

        /// Keep the microphone input running between recordings (hands-free), so each phrase starts at once
        /// even on a Bluetooth headset. Audio is still only stored while recording. Turn off to release it.
        pub fn keep_warm(&self, on: bool) -> Result<(), String> {
            let mut inner = self.0.lock().map_err(|_| "Dictation state unavailable")?;
            let (reply, wait) = mpsc::channel();
            worker(&mut inner).tx.send(Cmd::Warm(on, reply)).map_err(|_| "Microphone worker stopped.")?;
            wait.recv_timeout(Duration::from_secs(20)).map_err(|_| "Microphone did not open.".to_string())?
        }

        /// RMS of roughly the last 50 ms of microphone audio while recording (0 otherwise). Used by the
        /// hands-free loop to notice speech and pauses. Never blocks: a busy lock reads as silence.
        pub fn level(&self) -> f32 {
            let Ok(inner) = self.0.try_lock() else { return 0.0 };
            let (Some((rate, _)), Some(w)) = (inner.recording, inner.worker.as_ref()) else { return 0.0 };
            let Ok(buf) = w.samples.lock() else { return 0.0 };
            tail_rms(&buf, rate as usize / 20, rate)
        }

        pub fn discard(&self) {
            if let Ok(mut inner) = self.0.lock() {
                let was_recording = inner.recording.take().is_some();
                if let Some(w) = inner.worker.as_ref() {
                    if was_recording {
                        let (reply, wait) = mpsc::channel();
                        if w.tx.send(Cmd::Stop(reply)).is_ok() { let _ = wait.recv_timeout(Duration::from_secs(5)); }
                    }
                    // The capture stream is paused now, so nothing else writes here. Drop any captured
                    // microphone samples (and their memory) on every discard, recording or not.
                    if let Ok(mut buf) = w.samples.lock() { *buf = Vec::new(); }
                }
                inner.audio = None;
            }
        }
    }

    /// True when the system default input is a Bluetooth device (AirPods and the like). Opening a Bluetooth
    /// microphone makes macOS switch the headset into its call profile, which takes seconds each time the input
    /// is started from a stopped state; keeping it running (warm) pays that once.
    fn default_input_is_bluetooth() -> bool {
        use coreaudio_sys::*;
        use std::ffi::c_void;
        unsafe {
            let mut id: AudioDeviceID = 0;
            let mut size = std::mem::size_of::<AudioDeviceID>() as u32;
            let address = AudioObjectPropertyAddress { mSelector: kAudioHardwarePropertyDefaultInputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMaster };
            if AudioObjectGetPropertyData(kAudioObjectSystemObject, &address, 0, std::ptr::null(), &mut size, &mut id as *mut _ as *mut c_void) != 0 { return false; }
            let mut transport: u32 = 0;
            size = std::mem::size_of::<u32>() as u32;
            let address = AudioObjectPropertyAddress { mSelector: kAudioDevicePropertyTransportType, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMaster };
            if AudioObjectGetPropertyData(id, &address, 0, std::ptr::null(), &mut size, &mut transport as *mut _ as *mut c_void) != 0 { return false; }
            transport == kAudioDeviceTransportTypeBluetooth || transport == kAudioDeviceTransportTypeBluetoothLE
        }
    }

    /// The input to use: the user's choice if it still exists, otherwise the system default input.
    fn pick_device(selected: &Option<String>) -> Option<cpal::Device> {
        let host = cpal::default_host();
        if let Some(wanted) = selected {
            if let Some(found) = host.input_devices().ok().and_then(|mut all| all.find(|d| d.name().ok().as_deref() == Some(wanted.as_str()))) { return Some(found); }
        }
        host.default_input_device()
    }

    fn open_stream(samples: &Arc<Mutex<Vec<f32>>>, capturing: &Capturing, selected: &Option<String>) -> Result<Open, String> {
        let device = pick_device(selected).ok_or("No microphone found.")?;
        let name = device.name().unwrap_or_default();
        let config = device.default_input_config().map_err(|_| "Cannot read microphone settings.".to_string())?;
        let rate = config.sample_rate().0;
        let channels = config.channels() as usize;
        let cap = rate as usize * MAX_SECONDS;
        let first = Arc::new(AtomicBool::new(false));
        let (samples, first2, capturing) = (samples.clone(), first.clone(), capturing.clone());
        let push = move |mono: &mut dyn Iterator<Item = f32>| {
            if capturing.load(Ordering::SeqCst) {
                let mut buf = samples.lock().unwrap();
                let room = cap.saturating_sub(buf.len());
                if room > 0 { buf.extend(mono.take(room)); }
            }
            first2.store(true, Ordering::SeqCst);
        };
        let broken = Arc::new(AtomicBool::new(false));
        let on_error = || { let b = broken.clone(); move |_: cpal::StreamError| b.store(true, Ordering::SeqCst) };
        let stream = match config.sample_format() {
            cpal::SampleFormat::F32 => device.build_input_stream(&config.into(), move |data: &[f32], _| {
                push(&mut data.chunks(channels).map(|f| f.iter().sum::<f32>() / channels as f32));
            }, on_error(), None),
            cpal::SampleFormat::I16 => device.build_input_stream(&config.into(), move |data: &[i16], _| {
                push(&mut data.chunks(channels).map(|f| f.iter().map(|v| *v as f32 / 32768.0).sum::<f32>() / channels as f32));
            }, on_error(), None),
            cpal::SampleFormat::U16 => device.build_input_stream(&config.into(), move |data: &[u16], _| {
                push(&mut data.chunks(channels).map(|f| f.iter().map(|v| (*v as f32 - 32768.0) / 32768.0).sum::<f32>() / channels as f32));
            }, on_error(), None),
            _ => return Err("Unsupported microphone format.".into()),
        }
        .map_err(|_| "Cannot open the microphone. Check microphone permission for Harken.".to_string())?;
        // Opened but not capturing: paused keeps the unit initialised without recording.
        let _ = stream.pause();
        Ok(Open { stream, name, rate, first, broken, requested: selected.clone() })
    }

    /// Reuse the open stream unless the wanted input device changed.
    fn ensure(current: &mut Option<Open>, playing: &mut bool, samples: &Arc<Mutex<Vec<f32>>>, capturing: &Capturing, selected: &Option<String>) -> Result<(), String> {
        // Never enumerate devices here: listing inputs takes seconds on a busy Mac and this runs on every start.
        // A chosen microphone is reused as opened; the system default is re-checked with one cheap lookup.
        // A stream that reported an error (microphone unplugged, AirPods reconnected) is never reused.
        if current.as_ref().map_or(false, |o| o.broken.load(Ordering::SeqCst)) { *current = None; *playing = false; }
        let reuse = match (current.as_ref(), selected) {
            (Some(open), Some(_)) => open.requested == *selected,
            (Some(open), None) => open.requested.is_none() && cpal::default_host().default_input_device().and_then(|d| d.name().ok()).as_ref() == Some(&open.name),
            (None, _) => false,
        };
        if reuse { return Ok(()); }
        *current = None; // drop the old stream before opening another
        *playing = false;
        *current = Some(open_stream(samples, capturing, selected)?);
        Ok(())
    }

    /// Run the (open) stream and wait until audio is actually arriving. Bluetooth headsets need seconds here
    /// the first time because macOS switches them into their call profile.
    fn run_stream(open: &Open, playing: &mut bool) -> Result<(), String> {
        open.first.store(false, Ordering::SeqCst);
        if !*playing {
            open.stream.play().map_err(|_| "Cannot start the microphone.".to_string())?;
            *playing = true;
        }
        let began = Instant::now();
        while !open.first.load(Ordering::SeqCst) {
            if began.elapsed() > Duration::from_secs(8) {
                let _ = open.stream.pause();
                *playing = false;
                return Err("Microphone produced no audio. Check Sound input, or choose another microphone in Voice settings.".to_string());
            }
            std::thread::sleep(Duration::from_millis(2));
        }
        Ok(())
    }

    fn worker_loop(rx: mpsc::Receiver<Cmd>, samples: Arc<Mutex<Vec<f32>>>, capturing: Capturing) {
        let mut current: Option<Open> = None;
        let mut selected: Option<String> = None;
        let (mut playing, mut warm) = (false, false);
        for cmd in rx {
            match cmd {
                Cmd::Prepare(reply) => { let _ = reply.send(ensure(&mut current, &mut playing, &samples, &capturing, &selected)); }
                Cmd::SetDevice(name, reply) => {
                    selected = name;
                    current = None;
                    playing = false;
                    let mut result = ensure(&mut current, &mut playing, &samples, &capturing, &selected);
                    if result.is_ok() && warm { result = run_stream(current.as_ref().unwrap(), &mut playing); }
                    if result.is_err() { current = None; playing = false; }
                    let _ = reply.send(result);
                }
                Cmd::Warm(on, reply) => {
                    warm = on;
                    let result = if on {
                        ensure(&mut current, &mut playing, &samples, &capturing, &selected).and_then(|_| run_stream(current.as_ref().unwrap(), &mut playing))
                    } else {
                        if !capturing.load(Ordering::SeqCst) {
                            if let Some(open) = current.as_ref() { let _ = open.stream.pause(); }
                            playing = false;
                        }
                        Ok(())
                    };
                    // A stream that would not run is dropped, so the next attempt opens a fresh one.
                    if result.is_err() { current = None; playing = false; }
                    let _ = reply.send(result);
                }
                Cmd::Start(reply) => {
                    let result = ensure(&mut current, &mut playing, &samples, &capturing, &selected).and_then(|_| {
                        let open = current.as_ref().unwrap();
                        samples.lock().unwrap().clear();
                        capturing.store(true, Ordering::SeqCst);
                        let started = run_stream(open, &mut playing);
                        if started.is_err() { capturing.store(false, Ordering::SeqCst); }
                        started?;
                        // Wait for a little real audio, not just the first callback: a Bluetooth headset can
                        // deliver one buffer and then stall while its call profile comes up.
                        let need = open.rate as usize / 10;
                        let began = Instant::now();
                        while samples.lock().unwrap().len() < need {
                            if began.elapsed() > Duration::from_secs(8) {
                                capturing.store(false, Ordering::SeqCst);
                                if !warm { let _ = open.stream.pause(); playing = false; }
                                return Err("Microphone stalled. Choose another microphone in Voice settings.".to_string());
                            }
                            std::thread::sleep(Duration::from_millis(2));
                        }
                        Ok((open.rate, open.name.clone()))
                    });
                    // A stream that stalled or went silent is dead (device unplugged, headset reconnected under the
                    // same name): drop it so the next Start opens a fresh one instead of failing until restart.
                    if result.is_err() { capturing.store(false, Ordering::SeqCst); current = None; playing = false; }
                    let _ = reply.send(result);
                }
                Cmd::Stop(reply) => {
                    capturing.store(false, Ordering::SeqCst);
                    if !warm {
                        if let Some(open) = current.as_ref() { let _ = open.stream.pause(); }
                        playing = false;
                    }
                    let _ = reply.send(());
                }
            }
        }
    }

    fn tail_rms(samples: &[f32], window: usize, rate: u32) -> f32 {
        let warm = (rate as usize / 100).max(8);
        let seg = &samples[samples.len().saturating_sub(window.max(1) + warm)..];
        if seg.is_empty() { return 0.0; }
        let skip = if seg.len() > warm + 1 { warm } else { 0 };
        let a = 1.0 / (1.0 + 2.0 * std::f32::consts::PI * 200.0 / rate as f32);
        let (mut y, mut prev, mut sum, mut n) = (0f32, 0f32, 0f32, 0usize);
        for (i, &x) in seg.iter().enumerate() {
            y = a * (y + x - prev);
            prev = x;
            if i >= skip { sum += y * y; n += 1; }
        }
        if n == 0 { 0.0 } else { (sum / n as f32).sqrt() }
    }

    /// Whisper marks non-speech as `[BLANK_AUDIO]`, `(keyboard clicking)`, `[Music]` and the like. Drop a
    /// segment that is nothing but such an annotation so noise is never typed into a draft or mistaken
    /// for speech by the hands-free loop.
    fn is_annotation(piece: &str) -> bool {
        let t = piece.trim();
        t.len() >= 2 && ((t.starts_with('[') && t.ends_with(']')) || (t.starts_with('(') && t.ends_with(')')))
    }

    /// Mono 16 kHz f32 samples as a canonical 44-byte-header PCM16 WAV file.
    fn encode_wav(samples: &[f32]) -> Vec<u8> {
        let data_len = (samples.len() * 2) as u32;
        let mut out = Vec::with_capacity(44 + samples.len() * 2);
        out.extend_from_slice(b"RIFF");
        out.extend_from_slice(&(36 + data_len).to_le_bytes());
        out.extend_from_slice(b"WAVEfmt ");
        out.extend_from_slice(&16u32.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes()); // PCM
        out.extend_from_slice(&1u16.to_le_bytes()); // mono
        out.extend_from_slice(&(WHISPER_RATE as u32).to_le_bytes());
        out.extend_from_slice(&(WHISPER_RATE as u32 * 2).to_le_bytes());
        out.extend_from_slice(&2u16.to_le_bytes()); // block align
        out.extend_from_slice(&16u16.to_le_bytes()); // bits per sample
        out.extend_from_slice(b"data");
        out.extend_from_slice(&data_len.to_le_bytes());
        for v in samples { out.extend_from_slice(&((v.clamp(-1.0, 1.0) * 32767.0).round() as i16).to_le_bytes()); }
        out
    }

    /// Mono f32 at `rate` to 16 kHz. Rates above 16 kHz average each output sample's input span (a box
    /// low-pass); lower rates use linear interpolation, so no samples are ever left empty.
    fn resample(input: &[f32], rate: u32) -> Vec<f32> {
        if rate as usize == WHISPER_RATE || input.is_empty() { return input.to_vec(); }
        let ratio = rate as f64 / WHISPER_RATE as f64;
        let n = (input.len() as f64 / ratio).floor() as usize;
        if ratio < 1.0 {
            let last = input.len() - 1;
            return (0..n).map(|i| {
                let pos = i as f64 * ratio;
                let a = (pos as usize).min(last);
                let b = (a + 1).min(last);
                let frac = (pos - a as f64) as f32;
                input[a] * (1.0 - frac) + input[b] * frac
            }).collect();
        }
        (0..n).map(|i| {
            let (a, b) = ((i as f64 * ratio) as usize, (((i + 1) as f64 * ratio) as usize).min(input.len()));
            if b > a { input[a..b].iter().sum::<f32>() / (b - a) as f32 } else { 0.0 }
        }).collect()
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn resample_keeps_duration_and_level() {
            let input = vec![0.5f32; 48_000];
            let out = resample(&input, 48_000);
            assert_eq!(out.len(), 16_000);
            assert!(out.iter().all(|v| (*v - 0.5).abs() < 1e-6));
            assert_eq!(resample(&[0.25; 16_000], 16_000).len(), 16_000);
        }

        #[test]
        fn resample_upsamples_low_rates_without_inserting_zeros() {
            // 8 kHz is doubled by interpolation: a constant stays constant, with no gaps of zero.
            let out = resample(&vec![0.5f32; 8_000], 8_000);
            assert_eq!(out.len(), 16_000);
            assert!(out.iter().all(|v| (*v - 0.5).abs() < 1e-6), "no zero samples expected");
            // A ramp is interpolated, not alternated with zeros.
            assert_eq!(resample(&[0.0, 1.0], 8_000), vec![0.0, 0.5, 1.0, 1.0]);
            // Non-integer ratios work too (44.1 kHz) and keep level.
            let out = resample(&vec![0.25f32; 44_100], 44_100);
            assert!((out.len() as i64 - 16_000).abs() <= 1);
            assert!(out.iter().all(|v| (*v - 0.25).abs() < 1e-6));
            assert!(resample(&[], 8_000).is_empty());
        }

        #[test]
        fn level_reads_only_the_recent_audio_and_ignores_low_frequency_rumble() {
            let sine = |hz: f32, amp: f32, n: usize| -> Vec<f32> { (0..n).map(|i| amp * (2.0 * std::f32::consts::PI * hz * i as f32 / 48_000.0).sin()).collect() };
            assert_eq!(tail_rms(&[], 2400, 48_000), 0.0);
            // Speech-band tone in the last window: about amp / sqrt(2).
            let mut audio = vec![0.0f32; 5000];
            audio.extend(sine(1000.0, 0.5, 2400));
            let speech = tail_rms(&audio, 2400, 48_000);
            assert!(speech > 0.30 && speech < 0.37, "{speech}");
            // The same tone earlier, silence now: only the recent window counts.
            let mut audio = sine(1000.0, 0.5, 5000);
            audio.extend(vec![0.0f32; 2400]);
            assert!(tail_rms(&audio, 2400, 48_000) < 0.01);
            // Constant offset and 50 Hz rumble of the same amplitude are strongly suppressed.
            assert!(tail_rms(&vec![0.5f32; 10_000], 2400, 48_000) < 0.01);
            let rumble = tail_rms(&sine(50.0, 0.5, 10_000), 2400, 48_000);
            assert!(rumble < 0.15 && rumble < speech / 2.0, "{rumble}");
            let stt = NativeStt::default();
            assert_eq!(stt.level(), 0.0); // not recording
        }

        #[test]
        fn non_speech_annotations_are_dropped() {
            for noise in [" [BLANK_AUDIO]", "(keyboard clicking)", " [Music] ", "[ Silence ]"] { assert!(is_annotation(noise), "{noise}"); }
            for speech in [" Hello there.", " Use the (new) API", "[a] and b", "", "("] { assert!(!is_annotation(speech), "{speech}"); }
        }

        #[test]
        fn wav_has_a_valid_header_and_clamped_pcm16() {
            let wav = encode_wav(&[0.0, 0.5, -0.5, 2.0, -2.0]);
            assert_eq!(&wav[0..4], b"RIFF");
            assert_eq!(&wav[8..16], b"WAVEfmt ");
            assert_eq!(u32::from_le_bytes(wav[4..8].try_into().unwrap()) as usize, wav.len() - 8);
            assert_eq!(u16::from_le_bytes(wav[20..22].try_into().unwrap()), 1);
            assert_eq!(u16::from_le_bytes(wav[22..24].try_into().unwrap()), 1);
            assert_eq!(u32::from_le_bytes(wav[24..28].try_into().unwrap()), 16_000);
            assert_eq!(u32::from_le_bytes(wav[28..32].try_into().unwrap()), 32_000);
            assert_eq!(&wav[36..40], b"data");
            assert_eq!(u32::from_le_bytes(wav[40..44].try_into().unwrap()), 10);
            let pcm: Vec<i16> = wav[44..].chunks(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect();
            assert_eq!(pcm, vec![0, 16384, -16384, 32767, -32767]);
        }

        #[test]
        fn wav_command_requires_a_recording_and_returns_base64() {
            let stt = NativeStt::default();
            assert!(stt.wav().is_err());
            stt.0.lock().unwrap().audio = Some(vec![0.25; 16_000]);
            let v = stt.wav().unwrap();
            assert_eq!(v["mime"], "audio/wav");
            assert!((v["seconds"].as_f64().unwrap() - 1.0).abs() < 1e-6);
            assert!(!v["audio_base64"].as_str().unwrap().is_empty());
        }

        #[test]
        fn discard_clears_captured_samples_even_repeatedly() {
            let stt = NativeStt::default();
            let (tx, rx) = mpsc::channel::<Cmd>();
            std::thread::spawn(move || { for cmd in rx { if let Cmd::Stop(reply) = cmd { let _ = reply.send(()); } } });
            let samples = Arc::new(Mutex::new(vec![0.1f32; 1000]));
            {
                let mut inner = stt.0.lock().unwrap();
                inner.worker = Some(Worker { tx, samples: samples.clone() });
                inner.recording = Some((48_000, Instant::now()));
                inner.audio = Some(vec![0.2; 10]);
            }
            stt.discard();
            assert!(samples.lock().unwrap().is_empty());
            assert!(stt.0.lock().unwrap().audio.is_none());
            // Not recording any more, but stale samples must still be dropped on a repeated discard.
            samples.lock().unwrap().extend([0.3f32; 5]);
            stt.discard();
            assert!(samples.lock().unwrap().is_empty());
        }

        #[test]
        fn model_search_prefers_largest_ggml_file_and_ignores_others() {
            let dir = std::env::temp_dir().join(format!("harken-stt-test-{}", std::process::id()));
            let models = dir.join("models");
            std::fs::create_dir_all(&models).unwrap();
            std::fs::write(models.join("ggml-small.en.bin"), vec![0u8; 11_000_000]).unwrap();
            std::fs::write(models.join("ggml-tiny.en.bin"), vec![0u8; 10_500_000]).unwrap();
            std::fs::write(models.join("notes.txt"), b"x").unwrap();
            std::fs::write(models.join("ggml-broken.bin"), b"tiny").unwrap();
            assert_eq!(find_model(&Some(dir.clone())).unwrap().file_name().unwrap(), "ggml-small.en.bin");
            assert!(find_model(&Some(dir.join("missing"))).is_none());
            let _ = std::fs::remove_dir_all(dir);
        }

        fn app_dir() -> PathBuf {
            PathBuf::from(std::env::var("HOME").unwrap()).join("Library/Application Support/com.harken.desktop")
        }

        /// Manual end-to-end check: `cargo test --release live_dictation_smoke -- --ignored --nocapture`.
        /// Records 6 seconds from the default microphone (speak!), then transcribes on this Mac.
        #[test]
        #[ignore]
        fn live_dictation_smoke() {
            let stt = NativeStt::default();
            let t = Instant::now();
            stt.prepare().expect("prepare");
            println!("prepare (open, paused) took {:?}", t.elapsed());
            let t = Instant::now();
            stt.start().expect("start");
            println!("start() returned after {:?} (audio already flowing)", t.elapsed());
            std::thread::sleep(Duration::from_secs(6));
            let info = stt.stop().expect("stop");
            println!("recorded: {}", info);
            let t = Instant::now();
            let result = stt.transcribe(Some(app_dir()), String::new()).expect("transcribe");
            println!("transcribed in {:?}: {}", t.elapsed(), result);
        }

        /// Manual probe: a ping plays when recording starts; count out loud right after it.
        /// Prints when speech energy begins in the recording and what Whisper heard.
        #[test]
        #[ignore]
        fn speech_onset_probe() {
            let stt = NativeStt::default();
            stt.prepare().expect("prepare");
            for n in (1..=3).rev() { println!("Recording starts in {n}... get ready"); std::thread::sleep(Duration::from_secs(1)); }
            stt.start().expect("start");
            let _ = std::process::Command::new("afplay").arg("/System/Library/Sounds/Ping.aiff").spawn();
            println!(">>> SPEAK NOW: count one, two, three ... eight (8 seconds)");
            std::thread::sleep(Duration::from_secs(8));
            println!("Stopped. Transcribing...");
            let info = stt.stop().expect("stop");
            println!("recorded: {}", info);
            {
                let inner = stt.0.lock().unwrap();
                let audio = inner.audio.as_ref().unwrap();
                let win = WHISPER_RATE / 4; // 250 ms
                let rms: Vec<f32> = audio.chunks(win).map(|c| (c.iter().map(|v| v * v).sum::<f32>() / c.len() as f32).sqrt()).collect();
                println!("rms per 250 ms: {}", rms.iter().map(|r| format!("{:.3}", r)).collect::<Vec<_>>().join(" "));
            }
            let result = stt.transcribe(Some(app_dir()), String::new()).expect("transcribe");
            println!("whisper: {}", result["text"]);
        }

        /// Manual: `cargo test --release warm_start_latency -- --ignored --nocapture`
        #[test]
        #[ignore]
        fn list_devices_timing() {
            let host = cpal::default_host();
            let t = Instant::now();
            let default = host.default_input_device().and_then(|d| d.name().ok());
            println!("default_input_device+name: {:?} -> {:?}", t.elapsed(), default);
            let t = Instant::now();
            let all: Vec<_> = host.input_devices().expect("devices").collect();
            println!("input_devices(): {:?} ({} devices)", t.elapsed(), all.len());
            for d in all { let t = Instant::now(); let n = d.name(); println!("  name {:?} took {:?}", n, t.elapsed()); }
            let t = Instant::now();
            println!("default_input_is_bluetooth: {} in {:?}", default_input_is_bluetooth(), t.elapsed());
            let t = Instant::now();
            let _ = NativeStt::default().devices();
            println!("devices() json: {:?}", t.elapsed());
        }

        /// Manual: HARKEN_TEST_DEVICE="Jeff\u{2019}s AirPods Pro" cargo test --release device_cold_vs_warm -- --ignored --nocapture
        #[test]
        #[ignore]
        fn device_cold_vs_warm() {
            let stt = NativeStt::default();
            if let Ok(name) = std::env::var("HARKEN_TEST_DEVICE") { stt.set_device(Some(name)).expect("set_device"); }
            let round = |label: &str| {
                std::thread::sleep(Duration::from_secs(2));
                let t = Instant::now();
                stt.start().expect("start");
                let latency = t.elapsed();
                std::thread::sleep(Duration::from_millis(1500));
                let info = stt.stop().expect("stop");
                println!("{label}: device {}; start() {:?}; recorded {:.2} s of {:.2} s wall", info["device"], latency, info["seconds"].as_f64().unwrap(), info["wall_seconds"].as_f64().unwrap());
            };
            round("cold 1"); round("cold 2");
            let t = Instant::now();
            stt.keep_warm(true).expect("keep_warm");
            println!("keep_warm(true) took {:?}", t.elapsed());
            round("warm 1"); round("warm 2"); round("warm 3");
            stt.keep_warm(false).expect("release");
        }

        #[test]
        #[ignore]
        fn warm_start_latency() {
            let stt = NativeStt::default();
            let t = Instant::now();
            stt.prepare().expect("prepare");
            println!("prepare (open, paused): {:?}", t.elapsed());
            for round in 1..=4 {
                std::thread::sleep(Duration::from_secs(2));
                let t = Instant::now();
                stt.start().expect("start");
                let latency = t.elapsed();
                std::thread::sleep(Duration::from_millis(1500));
                let info = stt.stop().expect("stop");
                println!("round {round}: device {}; start() latency {:?}; recorded {} s of {} s wall", info["device"], latency, info["seconds"], info["wall_seconds"]);
            }
        }
    }
}

pub use imp::NativeStt;
pub type Shared = std::sync::Arc<NativeStt>;

fn data_dir(app: &tauri::AppHandle) -> Option<std::path::PathBuf> { app.path().app_data_dir().ok() }

#[tauri::command]
pub fn native_stt_status(app: tauri::AppHandle, state: tauri::State<'_, Shared>) -> Value { state.status(data_dir(&app)) }
#[tauri::command]
pub async fn native_stt_prepare(state: tauri::State<'_, Shared>) -> Result<(), String> {
    let stt = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || stt.prepare()).await.map_err(|_| "Microphone task failed.".to_string())?
}
#[tauri::command]
pub async fn native_stt_start(state: tauri::State<'_, Shared>) -> Result<(), String> {
    let stt = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || stt.start()).await.map_err(|_| "Microphone task failed.".to_string())?
}
#[tauri::command]
pub async fn native_stt_stop(state: tauri::State<'_, Shared>) -> Result<Value, String> {
    let stt = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || stt.stop()).await.map_err(|_| "Microphone task failed.".to_string())?
}
#[tauri::command]
pub async fn native_stt_transcribe(app: tauri::AppHandle, vocabulary: Option<String>, state: tauri::State<'_, Shared>) -> Result<Value, String> {
    let vocabulary = vocabulary.unwrap_or_default();
    if vocabulary.len() > 1000 { return Err("Vocabulary hints exceed 1000 bytes.".into()); }
    let (dir, stt) = (data_dir(&app), state.inner().clone());
    // Whisper is CPU-heavy; keep the async runtime and the UI responsive.
    tauri::async_runtime::spawn_blocking(move || stt.transcribe(dir, vocabulary)).await.map_err(|_| "Transcription task failed.".to_string())?
}
#[tauri::command]
pub fn native_stt_wav(state: tauri::State<'_, Shared>) -> Result<Value, String> { state.wav() }
#[tauri::command]
pub fn native_stt_level(state: tauri::State<'_, Shared>) -> f32 { state.level() }
#[tauri::command]
pub async fn native_stt_devices(state: tauri::State<'_, Shared>) -> Result<Value, String> {
    // Listing inputs can take seconds on a busy Mac; keep the UI thread free.
    let stt = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || stt.devices()).await.map_err(|_| "Microphone task failed.".to_string())
}
#[tauri::command]
pub async fn native_stt_set_device(name: Option<String>, state: tauri::State<'_, Shared>) -> Result<(), String> {
    if name.as_ref().map_or(false, |n| n.is_empty() || n.len() > 200) { return Err("Invalid microphone name.".into()); }
    let stt = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || stt.set_device(name)).await.map_err(|_| "Microphone task failed.".to_string())?
}
#[tauri::command]
pub async fn native_stt_keep_warm(on: bool, state: tauri::State<'_, Shared>) -> Result<(), String> {
    let stt = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || stt.keep_warm(on)).await.map_err(|_| "Microphone task failed.".to_string())?
}
#[tauri::command]
pub async fn native_stt_discard(state: tauri::State<'_, Shared>) -> Result<(), String> {
    // Discard waits for the microphone lock, which a slow start holds for seconds: never block the UI thread on it.
    let stt = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || stt.discard()).await.map_err(|_| "Microphone task failed.".to_string())
}
